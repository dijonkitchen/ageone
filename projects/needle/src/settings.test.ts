import { expect, test } from "bun:test";
import { parseSettings, serializeSettings } from "./settings";

const empty = { key: "", role: "default", proxy: "", pasted: "" };

test("a model key is only used with the gateway it was entered for", () => {
	const mine = { ...empty, key: "vercel-key", role: "cheap" };
	const saved = serializeSettings(mine, null, "vercel");
	expect(parseSettings(saved, "vercel")).toEqual(mine);
	expect(parseSettings(saved, "openrouter")).toEqual({ ...mine, key: "" });

	const both = serializeSettings(
		{ ...mine, key: "openrouter-key" },
		saved,
		"openrouter",
	);
	expect(parseSettings(both, "openrouter").key).toBe("openrouter-key");
	expect(parseSettings(both, "vercel").key).toBe("vercel-key");
});

test("a key saved without its gateway is not used", () => {
	expect(parseSettings('{"key":"whose?"}', "vercel").key).toBe("");
});

test("missing, damaged, and outdated settings fall back to the defaults", () => {
	for (const text of [
		null,
		"",
		"{nope",
		"null",
		"[]",
		'{"role":"retired","keys":null,"proxy":1}',
	])
		expect(parseSettings(text, "vercel")).toEqual(empty);
});
