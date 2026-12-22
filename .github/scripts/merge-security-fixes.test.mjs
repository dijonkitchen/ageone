// Run with: node --test '.github/scripts/*.test.mjs'
import assert from "node:assert/strict";
import { test } from "node:test";
import { decide, next, runsState, severityOf } from "./merge-security-fixes.mjs";

const run = (name, conclusion = "success", id = 1) => ({ id, name, status: conclusion ? "completed" : "in_progress", conclusion });
const passing = ["Evals", "PR title", "Projects", "Site"].map((name) => run(name));
const pr = (changes = {}) => ({
  number: 1,
  severity: "HIGH",
  draft: false,
  sameRepo: true,
  mergeable: true,
  commits: [{ author: "dependabot[bot]", verified: true }],
  files: ["projects/stock-screener/uv.lock"],
  runs: passing,
  otherChecks: [run("socket-security: Pull Request Alerts")],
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
  assert.equal(action({ otherChecks: [run("socket-security: Pull Request Alerts", "failure")] }), "leave");
});

test("judges each workflow by its newest run", () => {
  assert.equal(runsState([run("Site", "failure", 1), run("Site", "success", 2)], ["Site"]), "pass");
  assert.equal(runsState([run("Site", "success", 1), run("Site", "failure", 2)], ["Site"]), "fail");
});

test("leaves pull requests that anyone but Dependabot committed to", () => {
  const dependabot = { author: "dependabot[bot]", verified: true };
  assert.equal(action({ commits: [dependabot, { author: "dijonkitchen", verified: true }] }), "leave");
  assert.equal(action({ commits: [{ ...dependabot, verified: false }] }), "leave");
  assert.equal(action({ commits: [] }), "leave");
  assert.equal(action({ sameRepo: false }), "leave");
});

test("leaves workflow changes, and waits out conflicts", () => {
  assert.equal(action({ files: [".github/workflows/site.yml"] }), "leave");
  assert.equal(action({ mergeable: false }), "wait");
  assert.equal(action({ mergeable: null }), "wait");
});

test("picks the most severe, then the oldest", () => {
  const prs = [pr({ number: 3 }), pr({ number: 9, severity: "CRITICAL" }), pr({ number: 8, severity: "CRITICAL" }), pr({ number: 1, severity: "LOW" })];
  assert.equal(next(prs).number, 8);
  assert.equal(next([pr({ severity: "LOW" })]), undefined);
});
