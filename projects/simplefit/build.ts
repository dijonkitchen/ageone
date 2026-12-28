// Build the PWA into dist/ (or the folder given): bundle src/app.ts, copy public/, draw the PNG icons, and name the
// script and styles, in index.html and the service worker too, after a hash of every file: the build's version.
import { createHash } from "node:crypto";
import {
	cpSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { encodePng, icon } from "./src/png";

const out = process.argv[2] ?? join(import.meta.dir, "dist");
rmSync(out, { recursive: true, force: true });
const result = await Bun.build({
	entrypoints: [join(import.meta.dir, "src/app.ts")],
	outdir: out,
	minify: true,
	target: "browser",
});
if (!result.success) {
	for (const log of result.logs) console.error(log);
	process.exit(1);
}
cpSync(join(import.meta.dir, "public"), out, { recursive: true });
for (const size of [180, 512])
	writeFileSync(
		join(out, `icon-${size}.png`),
		encodePng(size, size, icon(size)),
	);
const hash = createHash("sha256");
for (const file of readdirSync(out).sort())
	hash.update(file).update(readFileSync(join(out, file)));
const version = hash.digest("hex").slice(0, 12);
for (const [name, type] of [
	["app", "js"],
	["styles", "css"],
])
	renameSync(
		join(out, `${name}.${type}`),
		join(out, `${name}.${version}.${type}`),
	);
for (const file of ["index.html", "sw.js"]) {
	const path = join(out, file);
	writeFileSync(
		path,
		readFileSync(path, "utf8").replaceAll("__VERSION__", version),
	);
}
console.log(`built ${out}`);
