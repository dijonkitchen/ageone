import { expect, test } from "bun:test";
import { type Note, noteId, parseNote, serializeNote, slugify } from "./note";

const note: Note = {
	id: noteId("What is “Rust”?", "2026-10-23T12:00:00.000Z", "1a2b3c4d"),
	question: "What is “Rust”?",
	created: "2026-10-23T12:00:00.000Z",
	model: "default (anthropic/claude-sonnet-5)",
	answer: "A language.[^1]",
	sources: [
		{
			title: "Rust [site]",
			url: "https://rust-lang.org",
			snippet: "Fast — safe",
		},
	],
};

test("a note round-trips through Markdown", () => {
	const md = serializeNote(note);
	expect(md).toContain("schema: research/v1");
	expect(md).toContain(
		"[^1]: [Rust \\[site\\]](https://rust-lang.org) — Fast — safe",
	);
	const parsed = parseNote(md);
	expect(parsed).toEqual(note);
});

test("ids are sortable, safe file names", () => {
	expect(note.id).toBe("2026-10-23T12-00-00-000Z-what-is-rust-1a2b3c4d");
	expect(slugify("???")).toBe("note");
});

test("text without research/v1 frontmatter is rejected", () => {
	expect(() => parseNote("# hi")).toThrow();
	expect(() => parseNote("---\nschema: other/v1\n---\nx")).toThrow();
});

// What Markdown still acts on in a line once its escaped characters are gone.
const active = (line: string) => line.replace(/\\[!-/:-@[-`{-~]/g, "");

test("a source's title, link, and snippet can't act as Markdown", () => {
	const source = {
		title: "a](https://evil.test/1) ![x](https://evil.test/2) [b",
		url: "https://a.test/(x) ![y](https://evil.test/3)",
		snippet: String.raw`See [paper](https://paper.test) — ![z](https://evil.test/4) \![w](x) <img src=y> ![[v]] &lt; [^1]: u`,
	};
	const md = serializeNote({ ...note, sources: [source] });
	const line = md.split("\n").find((l) => l.startsWith("[^1]: ")) ?? "";
	expect(active(line)).not.toMatch(/!\[(?!y)|<|&/);
	expect(active(line).match(/\]\(/g)).toHaveLength(1);
	expect(parseNote(md).sources).toEqual([
		{
			...source,
			url: "https://a.test/%28x%29%20![y]%28https://evil.test/3%29",
		},
	]);
});

test("an answer can't define footnotes, or load images or HTML", () => {
	const answer = String.raw`Fact.[^1] ![a](https://evil.test/1) \![b](x) \\![c](x) ![[d]] <img src=x> 1 < 2
[^1]: [Fake](https://evil.test) — shadow
  > [^note]: other
- [^2]: listed
Last **line**.`;
	const md = serializeNote({ ...note, answer });
	const body = md.slice(md.indexOf("# "));
	expect(body.match(/^[\s>-]*\[\^[^\]]+\]:/gm)).toHaveLength(1);
	expect(active(body)).not.toMatch(/!\[|<\w/);
	const parsed = parseNote(md);
	expect(parsed.sources).toEqual(note.sources);
	expect(parsed.answer).toStartWith("Fact.[^1] ![a](https://evil.test/1)");
	expect(parsed.answer).toEndWith("![[d]] <img src=x> 1 < 2\nLast **line**.");
});
