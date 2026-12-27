// Shared by the grader and the reference solution: find the relative links in Markdown prose
// (not in fenced code blocks or inline code) and resolve them from the file's folder.
import { posix } from "node:path";

const LINK = /\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g;

export function isRelative(target) {
  return !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith("#") && !target.startsWith("/");
}

export function resolveLink(file, target) {
  const hash = target.indexOf("#");
  const path = hash < 0 ? target : target.slice(0, hash);
  const frag = hash < 0 ? "" : target.slice(hash);
  return { path: posix.normalize(posix.join(posix.dirname(file), path)).replace(/\/$/, ""), frag };
}

// Calls fn(target) for every relative link in prose and replaces the target with its result.
export function mapLinks(text, fn) {
  let fenced = false;
  return text.split("\n").map((line) => {
    if (/^\s*(```|~~~)/.test(line)) { fenced = !fenced; return line; }
    if (fenced) return line;
    return line.split(/(`[^`]*`)/).map((part, i) => (i % 2 ? part : part.replace(LINK, (m, target, title) => (isRelative(target) ? `](${fn(target)}${title})` : m)))).join("");
  }).join("\n");
}
