// Run with: node --test '.github/scripts/*.test.mjs'
import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, isBreaking, lockedVersions, mainState, next, runsState, severityOf, versionHold } from "./merge-security-fixes.mjs";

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
  ];
  assert.equal(severityOf(1, alerts), "HIGH");
  assert.equal(severityOf(3, alerts), null);
  assert.equal(severityOf(4, alerts), "UNKNOWN");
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

test("compares every version a lock file holds of one package", () => {
  assert.equal(versionHold([change([["numpy", "1.26.4"], ["numpy", "2.5.4"]], [["numpy", "1.26.4"], ["numpy", "2.5.5"]])]), null);
  assert.match(versionHold([change([["numpy", "1.26.4"], ["numpy", "2.5.4"]], [["numpy", "2.5.5"]])]), /1\.26\.4 to 2\.5\.5/);
  assert.match(versionHold([change([["numpy", "2.5.4"]], [["numpy", "2.5.4"], ["numpy", "3.0.0"]])]), /2\.5\.4 to 3\.0\.0/);
  // One of two versions goes, and nothing new comes.
  const both = [["numpy", "1.26.4"], ["numpy", "2.5.4"]];
  assert.match(versionHold([minor, change(both, [["numpy", "2.5.4"]])]), /1\.26\.4 to 2\.5\.4/);
  assert.match(versionHold([minor, change(both, [["numpy", "1.26.4"]])]), /2\.5\.4 to 1\.26\.4/);
  assert.equal(versionHold([change([["numpy", "2.5.4"], ["numpy", "2.5.5"]], [["numpy", "2.5.5"]])]), null);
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
