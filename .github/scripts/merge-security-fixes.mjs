#!/usr/bin/env node
// Merge one Dependabot security pull request rated critical or high once every check on it passes,
// unless it holds a major or otherwise breaking version, which waits for a person.
// Usage: GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/name node .github/scripts/merge-security-fixes.mjs [--dry-run]
//   --dry-run   print the decision for every open Dependabot pull request and change nothing
// Run by .github/workflows/merge-security-fixes.yml. No dependencies.
// See docs/decisions/2026-12-22-auto-merge-security-fixes.md.
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DEPENDABOT = "dependabot[bot]";
const SEVERITIES = ["LOW", "MODERATE", "HIGH", "CRITICAL"];
const MERGE_FROM = SEVERITIES.indexOf("HIGH");
const PASSING = ["success", "neutral", "skipped"];

// The workflows that must have passed, by name: on a pull request, and on main (by file, to start them after a merge).
const PR_WORKFLOWS = ["Evals", "PR title", "Projects", "Site", "Spec check"];
const MAIN_WORKFLOWS = { Evals: "evals.yml", Projects: "projects.yml", Site: "site.yml", "Spec check": "spec-check.yml" };
// This workflow's own runs on main, which must not make it wait for itself.
const SELF = "Merge security fixes";
// The guard against a malicious release, so it must have run and succeeded.
const SOCKET = "socket-security: Socket Security: Pull Request Alerts";

/** "pass", "wait", or "fail" for the newest run of each workflow, where every name in `required` must have run. */
export function runsState(runs, required) {
  const newest = new Map();
  for (const run of runs) if (!newest.has(run.name) || run.id > newest.get(run.name).id) newest.set(run.name, run);
  const all = [...newest.values()];
  if (all.some((r) => r.status === "completed" && !PASSING.includes(r.conclusion))) return "fail";
  if (all.some((r) => r.status !== "completed") || required.some((name) => !newest.has(name))) return "wait";
  return "pass";
}

/** The checks on main: every workflow that a push or this script started there, and other apps' checks. All of MAIN_WORKFLOWS must have run. */
export function mainState(runs, otherChecks) {
  const started = runs.filter((r) => ["push", "workflow_dispatch"].includes(r.event) && r.name !== SELF);
  const states = [runsState(started, Object.keys(MAIN_WORKFLOWS)), runsState(otherChecks, [])];
  return states.find((s) => s === "fail") ?? states.find((s) => s === "wait") ?? "pass";
}

/** Every version of each package in a uv.lock file, or null if the file can't be read. */
export function lockedVersions(text) {
  const [head, ...blocks] = (text ?? "").split(/^\[\[package\]\]\r?$/m);
  if (!/^version = 1\r?$/m.test(head) || !blocks.length) return null;
  const versions = new Map();
  for (const block of blocks) {
    const name = block.match(/^name = "(.+)"\r?$/m)?.[1];
    if (!name) return null;
    // The project's own entry can have no version; that only matters if it changes.
    const version = block.match(/^version = "(.+)"\r?$/m)?.[1] ?? "none";
    versions.set(name, (versions.get(name) ?? new Set()).add(version));
  }
  return versions;
}

/**
 * Whether going from one version to another can break what uses it: the first number that isn't zero changes
 * (1.9 to 2.0, 0.6 to 0.7, 0.0.3 to 0.0.4), as in Cargo's and npm's caret ranges. So does anything that isn't
 * a plain step up between final releases: an older version, a pre-release, or a version this can't read.
 */
export function isBreaking(from, to) {
  const parts = (v) => v.match(/^(\d+(?:\.\d+)*)(?:\.post(\d+))?$/);
  const numbers = (v) => parts(v)?.[1].split(".").map(Number);
  const [a, b] = [numbers(from), numbers(to)];
  if (!a || !b) return true;
  const length = Math.max(a.length, b.length);
  const at = (v, i) => v[i] ?? 0;
  for (let i = 0, zeros = true; i < length; i++) {
    if (at(a, i) !== at(b, i)) return at(b, i) < at(a, i) || zeros;
    if (at(a, i) !== 0) zeros = false;
  }
  // The same release: 1.0 to 1.0.post1 is a step up, and the reverse is a step back.
  const post = (v) => Number(parts(v)[2] ?? -1);
  return post(to) < post(from);
}

/**
 * Why a pull request's version changes need a person, or null if they don't.
 * `files` holds each changed file's name, and for a lock file its text before and after. The lock files are read,
 * not Dependabot's title, which names neither the packages that moved along nor, for most security fixes, the update type.
 */
export function versionHold(files) {
  let changed = false;
  for (const { name, before, after } of files) {
    if (name.endsWith("pyproject.toml")) continue; // only the allowed range; the lock file next to it has the version
    if (!name.endsWith("uv.lock")) return `changes ${name}, whose versions this can't read`;
    const [old, now] = [lockedVersions(before), lockedVersions(after)];
    if (!old || !now) return `the versions in ${name} can't be read`;
    for (const [pkg, versions] of now) {
      const had = old.get(pkg);
      if (!had) continue; // a new package breaks nothing that already uses it
      const added = [...versions].filter((v) => !had.has(v));
      const removed = [...had].filter((v) => !versions.has(v));
      if (added.length || removed.length) changed = true;
      // A lock file can hold several versions of a package, one per Python version or platform. When one goes and
      // none comes, whoever had it moves to one that stays. Without reading who had which, any breaking pair holds.
      for (const to of added.length || !removed.length ? added : versions)
        for (const from of removed.length ? removed : had)
          if (isBreaking(from, to)) return `${pkg} ${from} to ${to} can be a breaking change`;
    }
  }
  return changed ? null : "no version change found in its lock files";
}

/** The highest severity among the open alerts that name this pull request as their fix, or null if there are none. */
export function severityOf(number, alerts) {
  const ranks = alerts.filter((a) => a.pullRequest === number).map((a) => SEVERITIES.indexOf(a.severity));
  // An unknown severity ranks -1; it never raises the maximum, so an unreadable rating is never merged.
  return ranks.length ? (SEVERITIES[Math.max(...ranks)] ?? "UNKNOWN") : null;
}

/** Whether to merge, wait for, or leave one pull request, and why. */
export function decide(pr) {
  if (pr.severity === null) return { action: "leave", reason: "no open security alert names it as the fix" };
  if (SEVERITIES.indexOf(pr.severity) < MERGE_FROM) return { action: "leave", reason: "rated below high" };
  if (pr.draft || !pr.sameRepo) return { action: "leave", reason: "a draft, or from another repository" };
  if (!pr.complete) return { action: "leave", reason: "GitHub didn't list all of its commits and files" };
  // GitHub signs Dependabot's commits as web-flow. Checking only the author would pass a commit anyone signed in its name.
  if (!pr.commits.length || pr.commits.some((c) => c.author !== DEPENDABOT || c.committer !== "web-flow" || !c.verified))
    return { action: "leave", reason: "has commits that Dependabot and GitHub didn't sign" };
  if (pr.files.some((f) => f.name.startsWith(".github/")))
    return { action: "leave", reason: "changes .github/, which the workflow token can't merge" };
  const hold = versionHold(pr.files);
  if (hold) return { action: "leave", reason: `needs a look: ${hold}` };
  const checks = [runsState(pr.runs, PR_WORKFLOWS), runsState(pr.otherChecks, [SOCKET])];
  if (pr.otherChecks.some((c) => c.name === SOCKET && c.status === "completed" && c.conclusion !== "success")) checks.push("fail");
  if (checks.includes("fail")) return { action: "leave", reason: "a check failed" };
  if (checks.includes("wait")) return { action: "wait", reason: "checks are still running" };
  if (pr.mergeable === null) return { action: "wait", reason: "GitHub hasn't worked out if it can merge yet" };
  if (!pr.mergeable) return { action: "wait", reason: "conflicts with main until Dependabot rebases it" };
  return { action: "merge", reason: "every check passes" };
}

/** The pull request to merge now: the most severe one that may merge, oldest first among equals. */
export function next(prs) {
  return prs
    .filter((pr) => decide(pr).action === "merge")
    .sort((a, b) => SEVERITIES.indexOf(b.severity) - SEVERITIES.indexOf(a.severity) || a.number - b.number)[0];
}

async function api(path, { method = "GET", body, raw = false } = {}) {
  const response = await fetch(`https://api.github.com/${path}`, {
    method,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: `application/vnd.github${raw ? ".raw" : ""}+json` },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return raw ? text : text ? JSON.parse(text) : null;
}

/** Every item of a REST list, across its pages. `key` is the field that holds the items, for lists that have one. */
async function list(path, key) {
  const items = [];
  for (let page = 1; ; page++) {
    const body = await api(`${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    const batch = key ? body[key] : body;
    items.push(...batch);
    if (batch.length < 100) return items;
  }
}

async function openAlerts(repo) {
  const [owner, name] = repo.split("/");
  const query = `query($owner: String!, $name: String!, $after: String) {
    repository(owner: $owner, name: $name) {
      vulnerabilityAlerts(first: 100, after: $after, states: OPEN) {
        pageInfo { hasNextPage endCursor }
        nodes { securityVulnerability { severity package { name } } vulnerableManifestPath dependabotUpdate { pullRequest { number } } }
      }
    }
  }`;
  const alerts = [];
  for (let after = null; ; ) {
    const { data, errors } = await api("graphql", { method: "POST", body: { query, variables: { owner, name, after } } });
    if (errors) throw new Error(`Dependabot alerts: ${JSON.stringify(errors)}`);
    const page = data.repository.vulnerabilityAlerts;
    for (const node of page.nodes)
      alerts.push({
        severity: node.securityVulnerability.severity,
        package: node.securityVulnerability.package.name,
        manifest: node.vulnerableManifestPath,
        pullRequest: node.dependabotUpdate?.pullRequest?.number ?? null,
      });
    if (!page.pageInfo.hasNextPage) return alerts;
    after = page.pageInfo.endCursor;
  }
}

/** A commit's checks from apps other than GitHub Actions, and its commit statuses, the older kind of check. */
async function readOtherChecks(repo, sha) {
  const checks = await list(`repos/${repo}/commits/${sha}/check-runs`, "check_runs");
  const statuses = await list(`repos/${repo}/commits/${sha}/statuses`);
  return [
    ...checks
      .filter((c) => c.app.slug !== "github-actions") // the workflow runs cover these
      .map((c) => ({ id: c.id, status: c.status, conclusion: c.conclusion, name: `${c.app.slug}: ${c.name}` })),
    ...statuses.map((s) => ({ id: s.id, status: s.state === "pending" ? "in_progress" : "completed", conclusion: s.state, name: `status: ${s.context}` })),
  ];
}

/** What decide() needs to know about a pull request. Only one rated high enough to merge is read in full. */
export async function readPullRequest(repo, { number, title }, alerts) {
  const severity = severityOf(number, alerts);
  if (SEVERITIES.indexOf(severity) < MERGE_FROM) return { number, title, severity };
  const pr = await api(`repos/${repo}/pulls/${number}`);
  const sha = pr.head.sha;
  const commits = await list(`repos/${repo}/pulls/${number}/commits`);
  const changed = await list(`repos/${repo}/pulls/${number}/files`);
  const runs = await list(`repos/${repo}/actions/runs?head_sha=${sha}&event=pull_request`, "workflow_runs");

  // The pull request's own changes: from where its branch left main, not from main's newest commit.
  const base = (await api(`repos/${repo}/compare/${pr.base.sha}...${sha}`)).merge_base_commit.sha;
  const read = (name, ref) => api(`repos/${repo}/contents/${encodeURI(name)}?ref=${ref}`, { raw: true });
  const files = [];
  for (const { filename: name, status } of changed) {
    const lock = name.endsWith("uv.lock") && status === "modified";
    files.push(lock ? { name, before: await read(name, base), after: await read(name, sha) } : { name });
  }
  return {
    number,
    sha,
    title,
    severity,
    draft: pr.draft,
    sameRepo: pr.head.repo?.full_name === repo,
    mergeable: pr.mergeable,
    // GitHub lists at most 250 commits and 3,000 files.
    complete: commits.length === pr.commits && changed.length === pr.changed_files,
    commits: commits.map((c) => ({ author: c.author?.login, committer: c.committer?.login, verified: c.commit.verification.verified })),
    files,
    runs,
    otherChecks: await readOtherChecks(repo, sha),
  };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const repo = process.env.GITHUB_REPOSITORY;
  const lines = [];
  const say = (line) => (console.log(line), lines.push(line));

  const alerts = await openAlerts(repo);
  const count = (s) => alerts.filter((a) => a.severity === s).length;
  say(`Open alerts: ${alerts.length} (${[...SEVERITIES].reverse().map((s) => `${count(s)} ${s.toLowerCase()}`).join(", ")})\n`);

  const open = (await list(`repos/${repo}/pulls?state=open&base=main`)).filter((pr) => pr.user.login === DEPENDABOT);
  const prs = [];
  for (const pr of open) prs.push(await readPullRequest(repo, pr, alerts)); // one at a time, within GitHub's request limits
  say("| Pull request | Severity | Decision |\n|---|---|---|");
  for (const pr of prs) {
    const { action, reason } = decide(pr);
    say(`| #${pr.number} ${pr.title} | ${pr.severity?.toLowerCase() ?? "none"} | ${action}: ${reason} |`);
  }

  // Start checks on main. One that can't start is tried again on the next run.
  const start = async (names) => {
    for (const name of names)
      try {
        await api(`repos/${repo}/actions/workflows/${MAIN_WORKFLOWS[name]}/dispatches`, { method: "POST", body: { ref: "main" } });
      } catch (error) {
        say(`\nCouldn't start ${name} on main: ${error.message}`);
        process.exitCode = 1;
      }
  };

  const mainSha = (await api(`repos/${repo}/commits/main`)).sha;
  const mainRuns = await list(`repos/${repo}/actions/runs?head_sha=${mainSha}&branch=main`, "workflow_runs");
  const state = mainState(mainRuns, await readOtherChecks(repo, mainSha));
  const pick = next(prs);
  if (!pick) say("\nNothing to merge.");
  else if (state !== "pass") {
    say(`\nNot merging #${pick.number} yet: the checks on main ${state === "fail" ? "failed" : "haven't all finished"}.`);
    if (!dryRun) await start(Object.keys(MAIN_WORKFLOWS).filter((name) => !mainRuns.some((r) => r.name === name)));
  } else if (dryRun) say(`\nWould merge #${pick.number}.`);
  // Someone else may have merged while this read the checks. GitHub has no way to merge only onto a given main.
  else if ((await api(`repos/${repo}/commits/main`)).sha !== mainSha) say(`\nNot merging #${pick.number} yet: main has moved.`);
  else {
    // `sha` makes GitHub refuse the merge if the branch moved since its checks were read.
    await api(`repos/${repo}/pulls/${pick.number}/merge`, {
      method: "PUT",
      body: { merge_method: "squash", sha: pick.sha, commit_title: `${pick.title} (#${pick.number})` },
    });
    say(`\nMerged #${pick.number}.`);
    // A merge made with the workflow's own token doesn't start main's checks, so start them here.
    await start(Object.keys(MAIN_WORKFLOWS));
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
