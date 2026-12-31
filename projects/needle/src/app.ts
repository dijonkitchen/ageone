import models from "../../../harness/models.json";
import { ask } from "./ask";
import { type Note, parseNote } from "./note";
import {
	type AnswerProvider,
	FakeAnswer,
	FakeSearch,
	GatewayAnswer,
	KagiProxySearch,
	PastedSearch,
	roleNames,
	type SearchProvider,
} from "./providers";
import { loadIndex, rebuildIndex, search } from "./search";
import { parseSettings, type Settings, serializeSettings } from "./settings";
import { DirectoryVault, mirror, opfsVault } from "./vault";
import { exportVault } from "./zip";

const $ = <T extends HTMLElement>(id: string) =>
	document.getElementById(id) as T;
const SETTINGS = "needle.settings";

const loadSettings = () =>
	parseSettings(localStorage.getItem(SETTINGS), models.gateway);

function providers(s: Settings): {
	search: SearchProvider;
	model: AnswerProvider;
} {
	return {
		search: s.proxy
			? new KagiProxySearch(s.proxy)
			: s.pasted.trim()
				? new PastedSearch(s.pasted)
				: new FakeSearch(),
		model: s.key ? new GatewayAnswer(s.role, s.key) : new FakeAnswer(),
	};
}

const status = (text: string) => {
	$("status").textContent = text;
};

function showNote(markdown: string) {
	const note: Note = parseNote(markdown);
	$("note").hidden = false;
	$("note-title").textContent = note.question;
	$("answer").textContent = note.answer;
	$("markdown").textContent = markdown;
	const list = $("sources");
	list.replaceChildren();
	note.sources.forEach((s, i) => {
		const li = document.createElement("li");
		li.id = `fn-${i + 1}`;
		const a = document.createElement("a");
		a.textContent = s.title;
		if (/^https?:\/\//.test(s.url)) a.href = s.url;
		a.rel = "noopener noreferrer";
		li.append(a, ` — ${s.snippet}`);
		list.append(li);
	});
}

async function main() {
	const vault = await opfsVault();
	const settings = loadSettings();
	const roleSelect = $<HTMLSelectElement>("role");
	for (const role of roleNames()) roleSelect.add(new Option(role, role));
	roleSelect.value = settings.role;
	$<HTMLInputElement>("key").value = settings.key;
	$<HTMLInputElement>("proxy").value = settings.proxy;
	$<HTMLTextAreaElement>("pasted").value = settings.pasted;

	const mode = () => {
		const p = providers(loadSettings());
		$("mode").textContent = `${p.search.constructor.name} + ${p.model.label}`;
	};
	mode();

	let index = await loadIndex(vault);
	let latestRender = 0;
	// Lists the notes matching the search field. Reads take time, so only the latest call may fill the list.
	const renderList = async () => {
		const render = ++latestRender;
		const query = $<HTMLInputElement>("library-search").value;
		const paths = query.trim()
			? search(index, query)
			: (await vault.list()).filter((p) => p.startsWith("research/")).reverse();
		const items: HTMLElement[] = [];
		for (const path of paths) {
			const markdown = await vault.read(path);
			if (!markdown) continue;
			const li = document.createElement("li");
			const b = document.createElement("button");
			b.type = "button";
			b.textContent = parseNote(markdown).question;
			b.addEventListener("click", () => showNote(markdown));
			li.append(b);
			items.push(li);
		}
		if (render === latestRender) $("notes").replaceChildren(...items);
	};
	// Before the first fill, which can take a while: text typed during it counts too.
	$("library-search").addEventListener("input", renderList);
	await renderList();

	// A device short on space may clear this page's storage, notes included, unless the browser agreed to keep it.
	// A browser that can't say counts as one that didn't agree, and neither check may get in the way of a question.
	let latestRisk = 0; // as in renderList, only the latest check may answer
	const showRisk = async () => {
		const check = ++latestRisk;
		let kept = false;
		try {
			kept = await navigator.storage.persisted();
		} catch {}
		try {
			const saved = (await vault.list()).some((p) => p.startsWith("research/"));
			if (check === latestRisk) $("at-risk").hidden = kept || !saved;
		} catch {}
	};
	showRisk();
	// Asked once a visit, with the first question: Firefox shows a prompt, which the answer doesn't wait for.
	let asked = false;
	const keepStorage = async () => {
		if (asked) return;
		asked = true;
		try {
			await navigator.storage.persist();
		} catch {}
		await showRisk();
	};

	$("ask-form").addEventListener("submit", async (e) => {
		e.preventDefault();
		const question = $<HTMLInputElement>("question").value.trim();
		if (!question) return;
		keepStorage();
		const button = $<HTMLButtonElement>("ask");
		button.disabled = true; // one question at a time
		status("Searching and answering…");
		try {
			const p = providers(loadSettings());
			const note = await ask(question, { vault, ...p });
			index = await loadIndex(vault);
			const path = `research/${note.id}.md`;
			showNote((await vault.read(path)) ?? "");
			await renderList();
			await showRisk();
			status(`Saved ${path}`);
		} catch (err) {
			status(`Failed: ${err instanceof Error ? err.message : String(err)}`);
		} finally {
			button.disabled = false;
		}
	});

	$("save").addEventListener("click", () => {
		const next: Settings = {
			key: $<HTMLInputElement>("key").value.trim(),
			role: roleSelect.value,
			proxy: $<HTMLInputElement>("proxy").value.trim(),
			pasted: $<HTMLTextAreaElement>("pasted").value,
		};
		localStorage.setItem(
			SETTINGS,
			serializeSettings(next, localStorage.getItem(SETTINGS), models.gateway),
		);
		mode();
		status("Settings saved");
	});

	$("export").addEventListener("click", async () => {
		const bytes = await exportVault(vault);
		const a = document.createElement("a");
		a.href = URL.createObjectURL(
			new Blob([bytes as BlobPart], { type: "application/zip" }),
		);
		a.download = "needle-vault.zip";
		a.click();
		URL.revokeObjectURL(a.href);
		status("Exported needle-vault.zip");
	});

	const picker = (
		window as unknown as {
			showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
		}
	).showDirectoryPicker;
	if (!picker) {
		$("mirror").textContent = "Mirror unavailable here: use Export zip";
		($("mirror") as HTMLButtonElement).disabled = true;
	} else {
		$("mirror").addEventListener("click", async () => {
			try {
				const handle = await picker.call(window);
				const { written, kept } = await mirror(
					vault,
					new DirectoryVault(handle),
				);
				status(
					`Mirrored ${written} note${written === 1 ? "" : "s"}${kept ? `; kept your edits in ${kept}` : ""}`,
				);
			} catch (err) {
				status(
					`Mirror failed: ${err instanceof Error ? err.message : String(err)}`,
				);
			}
		});
	}

	// Test hook: lets the end-to-end tests drop the index to prove it rebuilds from the vault.
	(window as unknown as { needle: unknown }).needle = {
		rebuildIndex: () => rebuildIndex(vault),
	};

	if ("serviceWorker" in navigator)
		navigator.serviceWorker.register("sw.js").catch(() => {});

	$<HTMLButtonElement>("ask").disabled = false;
}

main().catch((err) => {
	status(
		`Needle could not open: ${err instanceof Error ? err.message : String(err)}`,
	);
});
