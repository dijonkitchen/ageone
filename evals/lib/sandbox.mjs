// Cases, the files an agent case's container gets (evals/lib/harbor.mjs builds it), and a fresh empty directory with
// its own Git history for each single-call case, which runs on this machine.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT } from "../../harness/config.mjs";

const GIT_ID = ["-c", "user.name=evals", "-c", "user.email=evals@localhost", "-c", "commit.gpgsign=false"];
// Newer Git runs auto maintenance detached after a commit; it can still be writing into
// .git when the sandbox is removed, so sandbox repos turn it off for every Git command run in them.
const NO_AUTO_MAINTENANCE = [["maintenance.auto", "false"], ["gc.auto", "0"]];

export function git(cwd, ...args) {
  return execFileSync("git", [...GIT_ID, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

export function repoCommit() {
  const commit = git(ROOT, "rev-parse", "HEAD");
  // Results a run is writing aren't code, so they don't make the tree dirty.
  const dirty = git(ROOT, "status", "--porcelain", "--", ".", ":(exclude,glob)evals/results/**", ":(exclude,glob)experiments/*/results/**").length > 0;
  return { commit, dirty };
}

// Tune on train cases only; test cases hold out whole kinds of task (docs/decisions/2026-10-05-eval-hillclimbing.md).
export const SPLITS = ["train", "test"];

export function loadCases(casesDir) {
  return readdirSync(casesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(casesDir, d.name, "case.json")))
    .map((d) => {
      const dir = join(casesDir, d.name);
      const def = JSON.parse(readFileSync(join(dir, "case.json"), "utf8"));
      if (def.id !== d.name) throw new Error(`${dir}: id ${def.id} does not match its folder`);
      if (def.split !== undefined && !SPLITS.includes(def.split)) throw new Error(`${dir}: split must be ${SPLITS.join(" or ")}, not ${def.split}`);
      return { mode: "agent", split: "train", timeoutSec: 600, maxTurns: 40, needs: [], ...def, dir };
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

const filesUnder = (dir) => readdirSync(dir, { withFileTypes: true, recursive: true })
  .filter((d) => !d.isDirectory()).map((d) => join(d.parentPath, d.name)).sort();

// What a run was asked and how it was graded, as one short hash of the case folder and the shared grader helpers: the
// commit alone can't say, since many runs come from a tree with uncommitted changes. Reference solutions are left out,
// because a run with a model never uses them.
export function caseHash(caseDef) {
  const h = createHash("sha256");
  for (const f of filesUnder(caseDef.dir)) {
    const name = relative(caseDef.dir, f);
    if (!/^reference(-[a-z0-9-]+)?\.sh$/.test(name)) h.update(name).update("\0").update(readFileSync(f)).update("\0");
  }
  return h.update(readFileSync(join(ROOT, "evals", "lib", "check.sh"))).digest("hex").slice(0, 12);
}

// Of the repo's files, the ones an agent case's sandbox gets: none from an eval case folder (any folder holding a
// case.json, wherever it lives: graders and reference solutions) or from a results folder of the evals or an
// experiment (earlier answers, grader notes, and transcripts), so no agent can read how it will be graded.
export function sandboxFiles(files) {
  const caseDirs = files.filter((f) => /(^|\/)case\.json$/.test(f)).map((f) => f.slice(0, -"case.json".length)).filter(Boolean);
  return files.filter((f) => f && !/^(evals|experiments\/[^/]+)\/results\//.test(f) && !/^evals\/cases\//.test(f) && !caseDirs.some((d) => f.startsWith(d)));
}

// An empty directory for a single-call case, committed as `base` (and `setup` after the case's setup.sh), as an agent
// case's container is.
export function makeSandbox(runDir, caseDef, rep) {
  if (caseDef.mode !== "direct") throw new Error(`${caseDef.id}: agent cases run through Harbor`);
  const dir = mkdtempSync(join(runDir, `${caseDef.id}-${rep}-`));
  const work = join(dir, "work");
  mkdirSync(work);
  git(work, "init", "-q", "-b", "main");
  for (const [key, value] of NO_AUTO_MAINTENANCE) git(work, "config", key, value);
  git(work, "add", "-A");
  git(work, "commit", "-q", "--allow-empty", "-m", "base");
  if (existsSync(join(caseDef.dir, "setup.sh"))) {
    execFileSync("bash", [join(caseDef.dir, "setup.sh")], { cwd: work, env: scriptEnv(caseDef), stdio: "pipe" });
    git(work, "add", "-A");
    git(work, "commit", "-q", "--allow-empty", "-m", "setup");
  }
  return { dir, work, output: join(dir, "output.txt"), start: git(work, "rev-parse", "HEAD") };
}

// Setup, reference, and grader scripts get the case folder, the grader helpers (source "$EVALS_LIB/check.sh"),
// the repo root, and today's date. They need no network, so not the runner's NODE_USE_ENV_PROXY either, whose
// warning would push a Node grader's own message out of the recorded grader note.
export function scriptEnv(caseDef, extra = {}) {
  const { NODE_USE_ENV_PROXY, ...env } = process.env;
  return {
    ...env,
    CASE_DIR: caseDef.dir,
    EVALS_LIB: join(ROOT, "evals", "lib"),
    REPO_ROOT: ROOT,
    EVAL_TODAY: new Date().toISOString().slice(0, 10),
    ...extra,
  };
}

// Run a command with a wall-clock limit, streaming stdout lines to onLine; `kill()` stops it early.
export function runProcess(cmd, args, { cwd, env, timeoutMs, onLine, input }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let buffered = "";
    let killedFor = null;
    const kill = (reason) => {
      if (killedFor) return;
      killedFor = reason;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 5000).unref();
    };
    const timer = setTimeout(() => kill("timeout"), timeoutMs);
    child.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stdout += text;
      if (!onLine) return;
      // Split on LF only: pi's JSON mode allows U+2028/U+2029 inside strings.
      buffered += text;
      let nl;
      while ((nl = buffered.indexOf("\n")) >= 0) {
        const line = buffered.slice(0, nl).replace(/\r$/, "");
        buffered = buffered.slice(nl + 1);
        if (line) onLine(line, kill);
      }
    });
    child.stderr.on("data", (chunk) => (stderr += chunk.toString("utf8")));
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: stderr + String(err), killedFor });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (onLine && buffered.trim()) onLine(buffered.trim(), kill);
      resolve({ code, stdout, stderr, killedFor });
    });
    // A child may exit before reading its input; that is not an error.
    child.stdin.on("error", () => {});
    child.stdin.end(input ?? "");
  });
}
