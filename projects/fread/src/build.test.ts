import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the build gives the service worker, its cache, and the page one version", () => {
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
		expect(version).toBeDefined();
		const html = readFileSync(join(out, "index.html"), "utf8");
		expect(html).toContain(`<meta name="version" content="${version}">`);
		expect(sw + html).not.toContain("__VERSION__");
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});
