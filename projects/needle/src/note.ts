// The research/v1 note: frontmatter that Obsidian shows as properties, a cited answer with footnotes.
export type Source = { title: string; url: string; snippet: string };

export type Note = {
	id: string;
	question: string;
	created: string;
	model: string;
	answer: string;
	sources: Source[];
};

export const SCHEMA = "research/v1";

export function slugify(text: string): string {
	const slug = text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 48)
		.replace(/-+$/, "");
	return slug || "note";
}

// The random end keeps the same question, asked in two tabs at the same moment, from sharing a file.
export function noteId(
	question: string,
	created: string,
	unique = crypto.randomUUID().slice(0, 8),
): string {
	return `${created.replace(/[:.]/g, "-")}-${slugify(question)}-${unique}`;
}

export function notePath(id: string): string {
	return `research/${id}.md`;
}

// Single-line text keeps frontmatter values valid YAML double-quoted strings and Markdown links intact.
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

// Source titles and snippets come from the web, so nothing in them may act as Markdown: an image, for one, would load
// from its site when the note is opened in Obsidian.
const escapeText = (text: string) =>
	oneLine(text).replace(/[\\`*_[\]<>#|~=$%&^!]/g, "\\$&");
const unescapeText = (text: string) =>
	text.replace(/\\([\\`*_[\]<>#|~=$%&^!])/g, "$1");

// A link's address may not end the link early.
const linkUrl = (url: string) =>
	url.replace(/[\s()<>\\]/g, (c) =>
		c === "(" ? "%28" : c === ")" ? "%29" : encodeURIComponent(c),
	);

// The model has read the web too. Its answer keeps its formatting, but defines no footnotes, which could pass for the
// sources, and has no images, embeds, or HTML, which could load something: a backslash turns each into plain text.
const FOOTNOTE = /^[ \t>*+\-\d.)]*\[\^[^\]]+\]:.*(\n|$)/gm;
const LOADS = /(\\*)(!\[|<(?=[a-z/!?]))/gi;
const isEscaped = (slashes: string) => slashes.length % 2 === 1;
const cleanAnswer = (answer: string) =>
	answer
		.replace(FOOTNOTE, "")
		.replace(LOADS, (all, slashes: string) =>
			isEscaped(slashes) ? all : `${slashes}\\${all.slice(slashes.length)}`,
		)
		.trim();
const readAnswer = (answer: string) =>
	answer.replace(LOADS, (all, slashes: string) =>
		isEscaped(slashes) ? all.slice(1) : all,
	);

export function serializeNote(note: Note): string {
	const frontmatter = [
		"---",
		`schema: ${SCHEMA}`,
		`id: ${JSON.stringify(note.id)}`,
		`question: ${JSON.stringify(oneLine(note.question))}`,
		`created: ${JSON.stringify(note.created)}`,
		`model: ${JSON.stringify(note.model)}`,
		`sources: ${note.sources.length}`,
		"---",
	];
	const footnotes = note.sources.map(
		(s, i) =>
			`[^${i + 1}]: [${escapeText(s.title)}](${linkUrl(s.url)}) — ${escapeText(s.snippet)}`,
	);
	return [
		...frontmatter,
		"",
		`# ${oneLine(note.question)}`,
		"",
		cleanAnswer(note.answer),
		...(footnotes.length ? ["", ...footnotes] : []),
		"",
	].join("\n");
}

function parseValue(raw: string): unknown {
	try {
		return JSON.parse(raw);
	} catch {
		return raw; // an unquoted YAML scalar, such as the schema
	}
}

export function parseNote(markdown: string): Note {
	const match = /^---\n([\s\S]*?)\n---\n/.exec(markdown);
	if (!match) throw new Error("note has no frontmatter");
	const fields = new Map<string, unknown>();
	for (const line of (match[1] ?? "").split("\n")) {
		const m = /^(\w+): (.*)$/.exec(line);
		if (m) fields.set(m[1] ?? "", parseValue(m[2] ?? ""));
	}
	if (fields.get("schema") !== SCHEMA)
		throw new Error("not a research/v1 note");
	const body = markdown.slice(match[0].length);
	const sources: Source[] = [];
	const lines = body.split("\n");
	const answerLines: string[] = [];
	for (const line of lines) {
		const f = /^\[\^\d+\]: \[((?:\\.|[^\\\]])*)\]\(([^\s()]+)\) — (.*)$/.exec(
			line,
		);
		if (f)
			sources.push({
				title: unescapeText(f[1] ?? ""),
				url: f[2] ?? "",
				snippet: unescapeText(f[3] ?? ""),
			});
		else answerLines.push(line);
	}
	const answer = readAnswer(
		answerLines
			.join("\n")
			.replace(/^\s*# .*\n/, "")
			.trim(),
	);
	const str = (key: string) => String(fields.get(key) ?? "");
	return {
		id: str("id"),
		question: str("question"),
		created: str("created"),
		model: str("model"),
		answer,
		sources,
	};
}
