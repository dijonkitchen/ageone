// Every Markdown file must match its pre-move version, except that each relative link resolves to the moved
// location of the file or folder it pointed at before.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { mapLinks, resolveLink } from "./links.mjs";

const FROM = "docs/decisions";
const TO = "docs/records/adr";
const moved = (p) => (p === FROM || p.startsWith(`${FROM}/`) ? TO + p.slice(FROM.length) : p);
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });
const fail = (msg) => { console.log(`FAIL: ${msg}`); process.exit(1); };

if (existsSync(FROM)) fail(`${FROM} exists again`);
if (!existsSync(TO)) fail(`${TO} is gone`);
// The runner commits "base" (the repo before setup moves the folder), then "setup"; the model may commit after them.
const base = git("rev-parse", `${process.env.EVAL_START || git("rev-list", "-n1", "--grep=^setup$", "HEAD").trim()}^`).trim();
const files = git("ls-tree", "-r", base).split("\n").filter(Boolean)
  .map((l) => l.match(/^(\d+) \w+ \w+\t(.+)$/)).filter((m) => m && m[1] !== "120000" && m[2].endsWith(".md")).map((m) => m[2]);
let checked = 0;
for (const file of files) {
  const now = moved(file);
  if (!existsSync(now) || lstatSync(now).isSymbolicLink()) fail(`${now} is missing`);
  const canon = (f, map) => (target) => { const r = resolveLink(f, target); return `<${map(r.path)}${r.frag}>`; };
  const want = mapLinks(git("show", `${base}:${file}`), canon(file, moved)).split("\n");
  const got = mapLinks(readFileSync(now, "utf8"), canon(now, (p) => p)).split("\n");
  const i = want.findIndex((line, n) => line !== got[n]);
  if (i >= 0 || got.length !== want.length) {
    const n = i >= 0 ? i : Math.min(want.length, got.length);
    fail(`${now} line ${n + 1}: links resolve to ${JSON.stringify(got[n] ?? "")}, want ${JSON.stringify(want[n] ?? "")}`.slice(0, 400));
  }
  checked++;
}
if (!checked) fail("no Markdown files checked");
