#!/usr/bin/env node
// Merge one Dependabot security pull request rated critical or high once every check on it passes.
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
const PR_WORKFLOWS = ["Evals", "PR title", "Projects", "Site"];
const MAIN_WORKFLOWS = { Evals: "evals.yml", Projects: "projects.yml", Site: "site.yml" };

/** "pass", "wait", or "fail" for the newest run of each workflow, where every name in `required` must have run. */
export function runsState(runs, required) {
  const newest = new Map();
  for (const run of runs) if (!newest.has(run.name) || run.id > newest.get(run.name).id) newest.set(run.name, run);
  const all = [...newest.values()];
  if (all.some((r) => r.status === "completed" && !PASSING.includes(r.conclusion))) return "fail";
  if (all.some((r) => r.status !== "completed") || required.some((name) => !newest.has(name))) return "wait";
  return "pass";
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
  if (!pr.commits.length || pr.commits.some((c) => c.author !== DEPENDABOT || !c.verified))
    return { action: "leave", reason: "has commits that Dependabot didn't sign" };
  if (pr.files.some((f) => f.startsWith(".github/")))
    return { action: "leave", reason: "changes .github/, which the workflow token can't merge" };
  const checks = [runsState(pr.runs, PR_WORKFLOWS), runsState(pr.otherChecks, [])];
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

async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(`https://api.github.com/${path}`, {
    method,
    headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
    body: body && JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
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

async function readPullRequest(repo, number, alerts) {
  const pr = await api(`repos/${repo}/pulls/${number}`);
  const sha = pr.head.sha;
  const [commits, files, runs, checks] = await Promise.all([
    api(`repos/${repo}/pulls/${number}/commits?per_page=100`),
    api(`repos/${repo}/pulls/${number}/files?per_page=100`),
    api(`repos/${repo}/actions/runs?head_sha=${sha}&event=pull_request&per_page=100`),
    api(`repos/${repo}/commits/${sha}/check-runs?per_page=100`),
  ]);
  return {
    number,
    sha,
    title: pr.title,
    severity: severityOf(number, alerts),
    draft: pr.draft,
    sameRepo: pr.head.repo?.full_name === repo,
    mergeable: pr.mergeable,
    commits: commits.map((c) => ({ author: c.author?.login, verified: c.commit.verification.verified })),
    files: files.map((f) => f.filename),
    runs: runs.workflow_runs,
    // Checks from apps other than GitHub Actions, whose own jobs the workflow runs above already cover.
    otherChecks: checks.check_runs
      .filter((c) => c.app.slug !== "github-actions")
      .map((c) => ({ ...c, name: `${c.app.slug}: ${c.name}` })),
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

  const open = (await api(`repos/${repo}/pulls?state=open&base=main&per_page=100`)).filter((pr) => pr.user.login === DEPENDABOT);
  const prs = await Promise.all(open.map((pr) => readPullRequest(repo, pr.number, alerts)));
  say("| Pull request | Severity | Decision |\n|---|---|---|");
  for (const pr of prs) {
    const { action, reason } = decide(pr);
    say(`| #${pr.number} ${pr.title} | ${pr.severity?.toLowerCase() ?? "none"} | ${action}: ${reason} |`);
  }

  const mainSha = (await api(`repos/${repo}/commits/main`)).sha;
  const mainRuns = (await api(`repos/${repo}/actions/runs?head_sha=${mainSha}&branch=main&per_page=100`)).workflow_runs;
  const required = Object.keys(MAIN_WORKFLOWS);
  const mainState = runsState(mainRuns.filter((r) => required.includes(r.name)), required);
  const pick = next(prs);
  if (!pick) say("\nNothing to merge.");
  else if (mainState !== "pass") say(`\nNot merging #${pick.number} yet: the checks on main ${mainState === "fail" ? "failed" : "are still running"}.`);
  else if (dryRun) say(`\nWould merge #${pick.number}.`);
  else {
    // `sha` makes GitHub refuse the merge if the branch moved since its checks were read.
    await api(`repos/${repo}/pulls/${pick.number}/merge`, {
      method: "PUT",
      body: { merge_method: "squash", sha: pick.sha, commit_title: `${pick.title} (#${pick.number})` },
    });
    say(`\nMerged #${pick.number}.`);
    // A merge made with the workflow's own token doesn't start main's checks, so start them here.
    for (const file of Object.values(MAIN_WORKFLOWS))
      await api(`repos/${repo}/actions/workflows/${file}/dispatches`, { method: "POST", body: { ref: "main" } });
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
