// Build the PWA into dist/: bundle src/app.ts, copy public/, and stamp the page, its files, and its service worker with
// their version.
import { createHash } from "node:crypto";
import {
	appendFileSync,
	cpSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";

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
const hash = createHash("sha256");
for (const file of [
	"app.js",
	"index.html",
	"styles.css",
	"manifest.webmanifest",
	"icon.svg",
	"sw.js", // or a new worker alone would write over the cache in use
])
	hash.update(readFileSync(join(out, file)));
const version = hash.digest("hex").slice(0, 12);
appendFileSync(join(out, "app.js"), "\n// __VERSION__\n");
appendFileSync(join(out, "styles.css"), "\n/* __VERSION__ */\n");
for (const file of ["index.html", "app.js", "styles.css", "sw.js"]) {
	const path = join(out, file);
	writeFileSync(
		path,
		readFileSync(path, "utf8").replaceAll("__VERSION__", version),
	);
}
console.log(`built ${out}`);
