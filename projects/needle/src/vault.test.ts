import { expect, test } from "bun:test";
import { MemoryVault, mirror } from "./vault";
import { crc32, exportVault } from "./zip";

test("mirror copies new notes, not the index, and never overwrites an edited one", async () => {
	const from = new MemoryVault();
	const to = new MemoryVault();
	await from.write("research/a.md", "one");
	await from.write(".needle/index.json", "{}");
	expect(await mirror(from, to)).toEqual({ written: 1, kept: 0 });
	expect(await mirror(from, to)).toEqual({ written: 0, kept: 0 });
	expect(await to.list()).toEqual(["research/a.md"]);

	await to.write("research/a.md", "one, edited in Obsidian");
	await from.write("research/b.md", "two");
	expect(await mirror(from, to)).toEqual({ written: 1, kept: 1 });
	await to.write("research/b.md", "");
	expect(await mirror(from, to)).toEqual({ written: 0, kept: 2 });
	expect(await to.read("research/a.md")).toBe("one, edited in Obsidian");
	expect(await to.read("research/b.md")).toBe("");
});

test("crc32 matches the standard check value", () => {
	expect(crc32(new TextEncoder().encode("123456789")).toString(16)).toBe(
		"cbf43926",
	);
});

test("the zip export is a valid archive holding the notes", async () => {
	const vault = new MemoryVault();
	await vault.write("research/a.md", "hello");
	await vault.write(".needle/index.json", "{}");
	const bytes = await exportVault(vault);
	const text = new TextDecoder().decode(bytes);
	expect(text.startsWith("PK\u0003\u0004")).toBe(true);
	expect(text).toContain("research/a.md");
	expect(text).not.toContain("index.json");
	const path = `${import.meta.dir}/../.zip-test.zip`;
	await Bun.write(path, bytes);
	const proc = Bun.spawnSync([
		"python3",
		"-c",
		`import zipfile,sys;z=zipfile.ZipFile(sys.argv[1]);assert z.testzip() is None;print(z.read('research/a.md').decode())`,
		path,
	]);
	await Bun.file(path).delete();
	expect(proc.stdout.toString().trim()).toBe("hello");
});
