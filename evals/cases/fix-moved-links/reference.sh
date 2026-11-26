# Rewrite each link from the old location of its file and target to the new ones.
node --input-type=module - <<'JS'
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
const { mapLinks, resolveLink } = await import(`${process.env.CASE_DIR}/links.mjs`);
const FROM = "docs/decisions", TO = "docs/records/adr";
const rename = (p, a, b) => (p === a || p.startsWith(`${a}/`) ? b + p.slice(a.length) : p);
const files = execFileSync("git", ["ls-files", "*.md"], { encoding: "utf8" }).split("\n").filter((f) => f && !lstatSync(f).isSymbolicLink());
for (const file of files) {
  const was = rename(file, TO, FROM);
  const text = readFileSync(file, "utf8");
  const out = mapLinks(text, (target) => {
    const { path, frag } = resolveLink(was, target);
    const now = rename(path, FROM, TO);
    if (now === path && was === file) return target;
    return (posix.relative(posix.dirname(file), now) || ".") + (target.split("#")[0].endsWith("/") ? "/" : "") + frag;
  });
  if (out !== text) writeFileSync(file, out);
}
JS
