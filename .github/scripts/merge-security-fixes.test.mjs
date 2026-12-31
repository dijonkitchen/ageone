// Run with: node --test '.github/scripts/*.test.mjs'
import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, isBreaking, lockedVersions, main, mainState, next, runsState, severityOf, versionHold } from "./merge-security-fixes.mjs";

const run = (name, conclusion = "success", id = 1) => ({ id, name, status: conclusion ? "completed" : "in_progress", conclusion });
const passing = ["Evals", "PR title", "Projects", "Site", "Spec check"].map((name) => run(name));
const socket = (conclusion) => run("socket-security: Socket Security: Pull Request Alerts", conclusion);
const dependabot = { author: "dependabot[bot]", committer: "web-flow", verified: true };
/** A uv.lock holding [name, version] pairs. */
const lock = (...packages) =>
  `version = 1\nrevision = 5\nrequires-python = ">=3.12"\n\n` +
  packages.map(([name, version]) => `[[package]]\nname = "${name}"\nversion = "${version}"\ndependencies = [\n    { name = "x", version = "9" },\n]\n`).join("\n");
const change = (before, after, name = "projects/stock-screener/uv.lock") => ({ name, before: lock(...before), after: lock(...after) });
const minor = change([["aiohttp", "3.14.3"]], [["aiohttp", "3.14.4"]]);
const pr = (changes = {}) => ({
  number: 1,
  severity: "HIGH",
  draft: false,
  sameRepo: true,
  mergeable: true,
  complete: true,
  commits: [dependabot],
  files: [minor],
  runs: passing,
  otherChecks: [socket()],
  ...changes,
});
const action = (changes) => decide(pr(changes)).action;

test("merges critical and high fixes whose checks all pass", () => {
  assert.equal(action({}), "merge");
  assert.equal(action({ severity: "CRITICAL" }), "merge");
});

test("leaves moderate, low, unrated, and non-security updates for the weekly sweep", () => {
  for (const severity of ["MODERATE", "LOW", "UNKNOWN", null]) assert.equal(action({ severity }), "leave");
});

test("rates a pull request by the most severe alert it fixes", () => {
  const alerts = [
    { pullRequest: 1, severity: "LOW" },
    { pullRequest: 1, severity: "HIGH" },
    { pullRequest: 2, severity: "CRITICAL" },
    { pullRequest: null, severity: "CRITICAL" },
    { pullRequest: 4, severity: "SOMETHING_NEW" },
    { pullRequest: 5, severity: "SOMETHING_NEW" },
    { pullRequest: 5, severity: "HIGH" },
  ];
  assert.equal(severityOf(1, alerts), "HIGH");
  assert.equal(severityOf(3, alerts), null);
  assert.equal(severityOf(4, alerts), "UNKNOWN");
  assert.equal(severityOf(5, alerts), "UNKNOWN");
});

test("never merges with a failed, cancelled, running, or missing check", () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "action_required"])
    assert.equal(action({ runs: [...passing.slice(1), run("Evals", conclusion)] }), "leave");
  assert.equal(action({ runs: [...passing.slice(1), run("Evals", null)] }), "wait");
  assert.equal(action({ runs: passing.slice(1) }), "wait");
  assert.equal(action({ runs: [] }), "wait");
  assert.equal(action({ otherChecks: [socket(), run("another app: scan", "failure")] }), "leave");
  for (const missing of passing) assert.equal(action({ runs: passing.filter((r) => r !== missing) }), "wait", missing.name);
});

test("judges each workflow by its newest run", () => {
  assert.equal(runsState([run("Site", "failure", 1), run("Site", "success", 2)], ["Site"]), "pass");
  assert.equal(runsState([run("Site", "success", 1), run("Site", "failure", 2)], ["Site"]), "fail");
});

test("leaves pull requests that anyone but Dependabot committed to", () => {
  assert.equal(action({ commits: [dependabot, { ...dependabot, author: "dijonkitchen" }] }), "leave");
  // Written in Dependabot's name, but signed with someone else's verified key.
  assert.equal(action({ commits: [dependabot, { ...dependabot, committer: "dijonkitchen" }] }), "leave");
  assert.equal(action({ commits: [{ ...dependabot, verified: false }] }), "leave");
  assert.equal(action({ commits: [] }), "leave");
  assert.equal(action({ sameRepo: false }), "leave");
});

test("leaves workflow changes, and waits out conflicts", () => {
  assert.equal(action({ files: [minor, { name: ".github/workflows/site.yml" }] }), "leave");
  assert.equal(action({ mergeable: false }), "wait");
  assert.equal(action({ mergeable: null }), "wait");
});

test("picks the most severe, then the oldest", () => {
  const prs = [pr({ number: 3 }), pr({ number: 9, severity: "CRITICAL" }), pr({ number: 8, severity: "CRITICAL" }), pr({ number: 1, severity: "LOW" })];
  assert.equal(next(prs).number, 8);
  assert.equal(next([pr({ severity: "LOW" })]), undefined);
});

test("never merges without a successful Socket Security scan", () => {
  assert.equal(action({ otherChecks: [] }), "wait");
  assert.equal(action({ otherChecks: [run("socket-security: Socket Security: Project Report")] }), "wait");
  assert.equal(action({ otherChecks: [socket(null)] }), "wait");
  for (const conclusion of ["failure", "neutral", "skipped"]) assert.equal(action({ otherChecks: [socket(conclusion)] }), "leave");
});

test("leaves a pull request whose commits or files GitHub didn't list in full", () => {
  assert.equal(action({ complete: false }), "leave");
});

test("a breaking version changes the first number that isn't zero", () => {
  for (const [from, to] of [["1.8.0", "1.9.1"], ["1.8", "1.8.1"], ["0.6.4", "0.6.5"], ["2026.7.22", "2026.10.18"], ["1.0", "1.0.post1"], ["2.9.0.post0", "2.9.1"]])
    assert.equal(isBreaking(from, to), false, `${from} to ${to}`);
  for (const [from, to] of [["12.3.0", "13.0.0"], ["2.10", "4.0"], ["0.6.4", "0.7.0"], ["0.0.3", "0.0.4"], ["0.9", "1.0"], ["2026.12.1", "2027.1.1"]])
    assert.equal(isBreaking(from, to), true, `${from} to ${to}`);
});

test("treats a step back, a pre-release, or an unreadable version as breaking", () => {
  for (const [from, to] of [["1.9.1", "1.8.0"], ["2.9.0.post0", "2.9.0"], ["1.0.post2", "1.0.post1"], ["1.8.0", "1.9.0rc1"], ["1.8.0", "1!1.9.0"], ["1.8.0", "main"], ["none", "1.0"], ["1.8.0", "1.9.0+local"]])
    assert.equal(isBreaking(from, to), true, `${from} to ${to}`);
});

test("holds a major version, alone, in a group, or moved along in a lock file", () => {
  assert.equal(action({ files: [change([["pillow", "12.3.0"]], [["pillow", "13.0.0"]])] }), "leave");
  assert.equal(action({ severity: "CRITICAL", files: [change([["pillow", "12.3.0"]], [["pillow", "13.0.0"]])] }), "leave");
  const grouped = change([["aiohttp", "3.14.3"], ["soupsieve", "2.10"]], [["aiohttp", "3.14.4"], ["soupsieve", "4.0"]], "evals/mlflow/uv.lock");
  assert.equal(versionHold([minor, grouped]), "soupsieve 2.10 to 4.0 can be a breaking change");
});

test("holds any change to a package that a lock file holds at several versions", () => {
  const both = [["torch", "2.14.1"], ["torch", "2.14.1+cpu"]];
  for (const after of [[["torch", "2.14.1"], ["torch", "2.14.2+cpu"]], [["torch", "2.14.1"]], [["torch", "2.14.2"], ["torch", "2.14.2+cpu"]]]) {
    assert.match(versionHold([minor, change(both, after)]), /torch is locked at several versions/);
    assert.match(versionHold([minor, change(after, both)]), /torch is locked at several versions/);
  }
  assert.equal(versionHold([change([...both, ["a", "1.0"]], [...both, ["a", "1.1"]])]), null); // it didn't change
});

test("lets packages come and go with a minor fix", () => {
  assert.equal(versionHold([change([["a", "1.0"], ["gone", "1.0"]], [["a", "1.1"], ["new", "5.0"]])]), null);
});

test("holds a pull request whose version changes it can't read", () => {
  assert.equal(versionHold([minor, { name: "projects/stock-screener/pyproject.toml" }]), null);
  assert.match(versionHold([{ name: "projects/fread/bun.lock" }]), /can't read/); // another kind of lock file
  assert.match(versionHold([{ name: "projects/new/uv.lock" }]), /can't be read/); // added, or removed
  assert.match(versionHold([{ ...minor, after: "version = 2\n" + minor.after.slice(12) }]), /can't be read/); // a newer format
  assert.match(versionHold([{ ...minor, after: "" }]), /can't be read/);
  assert.match(versionHold([change([["a", "1.0"]], [["a", "1.0"]])]), /no version change/);
  assert.match(versionHold([]), /no version change/);
  assert.equal(lockedVersions("not a lock file"), null);
});

test("waits for every check on main, except this workflow's own runs", () => {
  const pushed = ["Evals", "Projects", "Site", "Spec check"].map((name) => ({ ...run(name), event: "push" }));
  const state = (runs, other = [run("socket-security: Socket Security: Project Report")]) => mainState(runs, other);
  assert.equal(state(pushed), "pass");
  assert.equal(state(pushed.slice(1)), "wait");
  assert.equal(state([...pushed.slice(0, 3), { ...run("Spec check", "failure"), event: "push" }]), "fail");
  assert.equal(state([...pushed, { ...run("Pages", null), event: "push" }]), "wait");
  assert.equal(state(pushed.map((r) => ({ ...r, event: "workflow_dispatch" }))), "pass");
  const own = run("Merge security fixes", null);
  assert.equal(state([...pushed, { ...own, event: "workflow_run" }, { ...own, event: "workflow_dispatch" }]), "pass");
  assert.equal(state(pushed, [run("another app: scan", "failure")]), "fail");
  assert.equal(state(pushed, [run("status: deploy", null)]), "wait");
});

/** Run the whole script against a pretend GitHub that has one Dependabot pull request, and return what it wrote there. */
async function writesOf(t, { to = "1.0.1", commits = 1, statuses = [], mainRuns = Object.keys(files), moved = false, down, dryRun = false }) {
  const writes = [];
  let mainReads = 0;
  const commit = (n) => ({ author: { login: n < 100 ? "dependabot[bot]" : "someone" }, committer: { login: "web-flow" }, commit: { verification: { verified: true } } });
  const routes = [
    [/^graphql$/, () => ({ data: { repository: { vulnerabilityAlerts: { pageInfo: {}, nodes: [{ securityVulnerability: { severity: "HIGH", package: { name: "a" } }, dependabotUpdate: { pullRequest: { number: 7 } } }] } } } })],
    [/pulls\?/, () => [{ number: 7, title: "bump a", user: { login: "dependabot[bot]" } }, { number: 8, title: "by a person", user: { login: "someone" } }]],
    [/pulls\/7$/, () => ({ head: { sha: "head", repo: { full_name: "o/r" } }, base: { sha: "base" }, draft: false, mergeable: true, commits, changed_files: 1 })],
    [/pulls\/7\/commits.*page=(\d+)$/, (page) => Array.from({ length: commits }, (_, n) => commit(n)).slice((page - 1) * 100, page * 100)],
    [/pulls\/7\/files/, () => [{ filename: "projects/x/uv.lock", status: "modified" }]],
    [/compare\/base\.\.\.head$/, () => ({ merge_base_commit: { sha: "fork" } })],
    [/contents\/projects\/x\/uv\.lock\?ref=(\w+)$/, (ref) => lock(["a", { fork: "1.0.0", head: to }[ref]])],
    [/runs\?head_sha=head/, () => ({ workflow_runs: passing.map((r) => ({ ...r, event: "pull_request" })) })],
    [/runs\?head_sha=main1/, () => ({ workflow_runs: [...mainRuns.map((name) => ({ ...run(name), event: "push" })), { ...run("Merge security fixes", null), event: "workflow_run" }] })],
    [/commits\/(head|main1)\/check-runs/, () => ({ check_runs: [{ ...run("Socket Security: Pull Request Alerts"), app: { slug: "socket-security" } }, { ...run("offline", "failure"), app: { slug: "github-actions" } }] })],
    [/commits\/(head|main1)\/statuses/, (ref) => (ref === "head" ? statuses : [])],
    [/commits\/main$/, () => ({ sha: moved && ++mainReads > 1 ? "main2" : "main1" })],
    [/pulls\/7\/merge$/, () => ({ merged: true })],
    [/dispatches$/, () => ""],
  ];
  t.mock.method(console, "log", () => {});
  t.mock.method(globalThis, "fetch", async (url, { method, body }) => {
    const path = url.replace("https://api.github.com/", "").replace("repos/o/r/", "");
    if (method !== "GET" && path !== "graphql") writes.push(`${method} ${path} ${body}`);
    if (down && path.includes(down)) return { ok: false, status: 500, text: async () => "down" };
    const [route, answer] = routes.find(([pattern]) => pattern.test(path)) ?? assert.fail(`unexpected request: ${path}`);
    const reply = answer(path.match(route)[1]);
    return { ok: true, status: 200, text: async () => (typeof reply === "string" ? reply : JSON.stringify(reply)) };
  });
  const before = process.exitCode;
  await main("o/r", dryRun);
  process.exitCode = before; // a failed dispatch sets it
  return writes;
}
const files = { Evals: "evals.yml", Projects: "projects.yml", Site: "site.yml", "Spec check": "spec-check.yml" };
const starts = (...names) => names.map((name) => `POST actions/workflows/${files[name]}/dispatches {"ref":"main"}`);
const merge = 'PUT pulls/7/merge {"merge_method":"squash","sha":"head","commit_title":"bump a (#7)"}';

test("merges one pull request at the commit it checked, then starts main's checks", async (t) => {
  assert.deepEqual(await writesOf(t, {}), [merge, ...starts(...Object.keys(files))]);
});

test("starts the rest of main's checks when one can't start, and starts a missing one on the next run", async (t) => {
  assert.deepEqual(await writesOf(t, { down: "projects.yml" }), [merge, ...starts(...Object.keys(files))]);
  t.mock.restoreAll();
  assert.deepEqual(await writesOf(t, { mainRuns: ["Evals", "Site", "Spec check"] }), starts("Projects"));
});

for (const [name, options] of Object.entries({
  "in a dry run": { dryRun: true },
  "in a dry run with a check missing on main": { dryRun: true, mainRuns: [] },
  "for a major version": { to: "2.0.0" },
  "when a commit past the first hundred isn't Dependabot's": { commits: 101 },
  "while a commit status is pending": { statuses: [{ id: 1, context: "ci", state: "pending" }] },
  "when someone else merged meanwhile": { moved: true },
}))
  test(`writes nothing ${name}`, async (t) => assert.deepEqual(await writesOf(t, options), []));
