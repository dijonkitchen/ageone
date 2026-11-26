// One sentence per prose line, with the wording, paragraphs, list markers, headings, code, tables, and link
// targets as before, and no continuation line that would start a new block (a quote outside a quote).
import { readFileSync } from "node:fs";
import { join } from "node:path";

const FILES = [["docs/guides/releasing.md", "releasing.md"], ["docs/guides/README.md", "README.md"], ["projects/notes/README.md", "notes.md"]];
const before = join(process.argv[2], "before");
const fail = (file, msg) => { console.log(`FAIL: ${file}: ${msg}`.slice(0, 400)); process.exit(1); };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const strip = (l) => l.replace(/^[\s>]*/, "");

function parse(text) {
  const out = { code: [], tables: [], headings: [], refs: [], hard: [], markers: [], blocks: [], prose: [], links: [...text.matchAll(/\]\(([^)]*)\)/g)].map((m) => m[1]) };
  let fence = null;
  let block = [];
  const end = () => { if (block.length) out.blocks.push(block); block = []; };
  for (const line of text.split("\n")) {
    if (fence !== null) { out.code.at(-1).push(line); if (/^\s*(```|~~~)/.test(line)) fence = null; continue; }
    if (/^\s*(```|~~~)/.test(line)) { end(); fence = line; out.code.push([line]); continue; }
    if (!line.trim()) { end(); continue; }
    if (/^\s*\|/.test(line)) { end(); out.tables.push(line); continue; }
    if (/^#{1,6} /.test(line)) { end(); out.headings.push(line); continue; }
    if (/^ {0,3}\[[^\]]+\]:\s/.test(line)) { end(); out.refs.push(line); continue; }
    if (/( {2,}|\\)$/.test(line)) out.hard.push(line.trim());
    const marker = line.match(/^(\s*)([-*+]|\d+[.)])\s/);
    if (marker) out.markers.push(marker[1] + marker[2]);
    block.push(line);
    out.prose.push(line);
  }
  end();
  return out;
}

for (const [file, name] of FILES) {
  let now;
  try { now = readFileSync(file, "utf8"); } catch { fail(file, "missing"); }
  const was = readFileSync(join(before, name), "utf8");
  const words = (t) => t.split("\n").map(strip).join(" ").split(/\s+/).filter(Boolean).join(" ");
  if (words(now) !== words(was)) fail(file, "wording changed");
  const a = parse(was);
  const b = parse(now);
  if (!same(a.code, b.code)) fail(file, "a code block changed");
  if (!same(a.tables, b.tables)) fail(file, "a table changed");
  if (!same(a.headings, b.headings)) fail(file, "headings changed");
  if (!same(a.refs, b.refs)) fail(file, "a link reference definition changed");
  if (!same(a.hard, b.hard)) fail(file, `hard line breaks changed: ${JSON.stringify(b.hard)}`);
  if (!same(a.links, b.links)) fail(file, `link targets changed: ${JSON.stringify(b.links)}`);
  if (!same(a.markers, b.markers)) fail(file, `list items changed: ${JSON.stringify(b.markers)}`);
  const joined = (blocks) => blocks.map((bl) => bl.map(strip).join(" "));
  if (!same(joined(a.blocks), joined(b.blocks))) fail(file, "paragraphs, list items, or quotes were merged or split");
  b.blocks.forEach((bl, i) => {
    const quoted = /^\s*>/.test(a.blocks[i][0]);
    if (quoted && !/^\s*>/.test(bl[0])) fail(file, `the quote no longer starts with >: ${bl[0]}`);
    if (!quoted) for (const l of bl) if (/^\s*>/.test(l)) fail(file, `a line starts a quote: ${l}`);
  });
  for (const line of b.prose) {
    const text = strip(line).replace(/^([-*+]|\d+[.)])\s+/, "").replace(/`[^`]*`/g, "code").replace(/\]\([^)]*\)/g, "]");
    if (/[.!?]["')\]]*\s+[A-Z0-9]/.test(text)) fail(file, `a line holds more than one sentence: ${line}`);
    if (/\b(e\.g|i\.e)\.$/.test(line.trim())) fail(file, `a line breaks after an abbreviation: ${line}`);
    if (!/( {2,}|\\)$/.test(line) && !/[.!?:;,]["')\]*_`]*$/.test(line)) fail(file, `a line breaks mid-clause: ${line}`);
  }
}
