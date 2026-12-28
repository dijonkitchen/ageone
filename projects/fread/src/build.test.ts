import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the build gives the service worker, the page, and its files one version", () => {
	const out = mkdtempSync(join(tmpdir(), "fread-build-"));
	try {
		const build = Bun.spawnSync([
			process.execPath,
			join(import.meta.dir, "../build.ts"),
			out,
		]);
		expect(build.exitCode).toBe(0);
		const sw = readFileSync(join(out, "sw.js"), "utf8");
		const version = /const VERSION = "([0-9a-f]{12})";/.exec(sw)?.[1];
		if (!version) throw new Error("no version in sw.js");
		const html = readFileSync(join(out, "index.html"), "utf8");
		expect(html).toContain(`<meta name="version" content="${version}">`);
		for (const file of ["app.js", "styles.css"])
			expect(readFileSync(join(out, file), "utf8")).toContain(version);
		for (const file of ["sw.js", "index.html", "app.js", "styles.css"])
			expect(readFileSync(join(out, file), "utf8")).not.toContain(
				"__VERSION__",
			);
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});
