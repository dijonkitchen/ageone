import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("the build names the service worker's cache after its version", () => {
	const out = mkdtempSync(join(tmpdir(), "needle-build-"));
	try {
		const build = Bun.spawnSync([
			process.execPath,
			join(import.meta.dir, "../build.ts"),
			out,
		]);
		expect(build.exitCode).toBe(0);
		const sw = readFileSync(join(out, "sw.js"), "utf8");
		expect(sw).toMatch(/const CACHE = "needle-[0-9a-f]{12}";/);
		expect(sw).not.toContain("__VERSION__");
	} finally {
		rmSync(out, { recursive: true, force: true });
	}
});
