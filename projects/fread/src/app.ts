// The page: wires the pure modules to the DOM, IndexedDB, and the service worker. Every feed string goes in
// as text, except article HTML, which goes in only after sanitize().

import { fetchFeed, normalizeFeedUrl, PageError } from "./fetch";
import { parseOpml, toOpml } from "./opml";
import { IMAGE_PLACEHOLDER_CLASS, sanitize } from "./sanitize";
import * as store from "./store";
import { ROLES, summarize } from "./summarize";

const DB = "fread";
const RELOADED = "fread.reloaded"; // the version this tab last reloaded for
let state = store.emptyState();
/** What is on screen: a feed's articles (or all), and at most an open article, the phone menu, and settings on top. */
interface View {
	feed: string | null;
	item: string | null;
	menu: boolean;
	settings: boolean;
}
const LIST: View = { feed: null, item: null, menu: false, settings: false };
let current = LIST;

// Persistence: one IndexedDB record holding the state as JSON.

function idb(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const open = indexedDB.open(DB, 1);
		open.onupgradeneeded = () => open.result.createObjectStore("kv");
		open.onsuccess = () => resolve(open.result);
		open.onerror = () => reject(open.error);
	});
}

async function load(): Promise<store.State> {
	const db = await idb();
	return new Promise((resolve) => {
		const get = db.transaction("kv").objectStore("kv").get("state");
		get.onsuccess = () =>
			resolve(
				store.deserialize(typeof get.result === "string" ? get.result : null),
			);
		get.onerror = () => resolve(store.emptyState());
	});
}

async function write(json: string): Promise<void> {
	const db = await idb();
	return new Promise((resolve, reject) => {
		const tx = db.transaction("kv", "readwrite");
		tx.objectStore("kv").put(json, "state");
		tx.oncomplete = () => resolve();
		tx.onabort = () => reject(tx.error); // any failure ends here, such as a full disk
	});
}

/** Work whose result isn't in the state yet: a summary on its way, which is paid for, or a file being imported. */
let working = 0;

let saving: Promise<void> = Promise.resolve();
/** Whether the last write worked. Each one holds the whole state, so a later one makes up for a failure. */
let saved = true;
function save(): void {
	const json = store.serialize(state);
	saving = saving
		.then(() => write(json))
		.then(
			() => {
				saved = true;
			},
			() => {
				saved = false;
			},
		);
}

function update(next: store.State): void {
	if (next === state) return;
	state = next;
	save();
	render();
}

// DOM helpers

const $ = <T extends HTMLElement | null = HTMLElement>(selector: string) =>
	document.querySelector(selector) as T;

function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	props: Partial<HTMLElementTagNameMap[K]> = {},
	...kids: (Node | string)[]
) {
	const node = Object.assign(document.createElement(tag), props);
	node.append(...kids);
	return node;
}

let clearing: ReturnType<typeof setTimeout> | undefined;
function status(text: string, brief = false): void {
	clearTimeout(clearing);
	$("#status").textContent = text;
	if (brief) clearing = setTimeout(() => status(""), 5000);
}

const dateText = (iso: string | null) =>
	iso
		? new Date(iso).toLocaleDateString(undefined, {
				year: "numeric",
				month: "short",
				day: "numeric",
			})
		: "";

// Rendering

function applyTheme(): void {
	const theme = state.settings.theme;
	if (theme === "auto") document.documentElement.removeAttribute("data-theme");
	else document.documentElement.setAttribute("data-theme", theme);
}

function render(): void {
	applyTheme();
	const counts = store.unreadCounts(state);
	const total = [...counts.values()].reduce((a, b) => a + b, 0);
	const feeds = $("#feeds");
	feeds.replaceChildren(
		feedButton(null, "All articles", total),
		...state.feeds.map((f) =>
			feedButton(f.url, f.title, counts.get(f.url) ?? 0, f.error),
		),
	);
	const shown = state.feeds.find((f) => f.url === current.feed);
	$("#menu-title").textContent = shown?.title ?? "All articles";
	const unread = shown ? (counts.get(shown.url) ?? 0) : total;
	$("#menu-count").textContent = unread ? String(unread) : "";
	renderFailures();
	($("#unread-only") as HTMLInputElement).checked = state.settings.unreadOnly;
	const items = store.visibleItems(state, current.feed);
	const list = $("#items");
	list.replaceChildren(
		...items.map(([key, item]) => {
			const feed = state.feeds.find((f) => f.url === item.feed);
			const button = el(
				"button",
				{
					className: `item${item.read ? "" : " unread"}${key === current.item ? " current" : ""}`,
					type: "button",
				},
				el("span", { className: "item-title", textContent: item.title }),
				el("span", {
					className: "item-meta",
					textContent: [feed?.title, dateText(item.published)]
						.filter(Boolean)
						.join(" · "),
				}),
			);
			button.dataset.key = key;
			button.addEventListener("click", () => open(key));
			return el("li", {}, button);
		}),
	);
	if (!items.length)
		list.append(
			el("li", {
				className: "empty",
				textContent: state.feeds.length
					? "Nothing to read."
					: "Add a feed to start.",
			}),
		);
	renderReader();
}

/** Above the articles: why the feeds on show couldn't be fetched, for touch, keyboard, and screen reader alike. */
function renderFailures(): void {
	const reasons = store.failures(state, current.feed);
	const count = [...reasons.values()].flat().length;
	const box = $("#failures") as HTMLDetailsElement;
	box.hidden = !count;
	$("#failures summary").textContent = current.feed
		? "This feed couldn't be updated"
		: `${count} feed${count > 1 ? "s" : ""} couldn't be updated`;
	$("#reasons").replaceChildren(
		...[...reasons].map(([reason, titles]) =>
			el(
				"li",
				{},
				...(current.feed
					? []
					: [el("strong", { textContent: titles.join(", ") })]),
				el("p", { textContent: reason }),
			),
		),
	);
}

// Going back: each thing opened over the list is a browser history entry, so an iPhone's edge swipe, Android's
// back, and the browser's own button close it, exactly as the app's buttons do. The list is always entry 0, so
// choosing feeds piles nothing up and going back from the list leaves the app.

interface Entry extends View {
	depth: number; // entries between this one and the list
	place: Place | null; // kept here too, so it outlives a reload
}
/** Where the list was when an article was opened, to return to even if a refresh added articles above. */
interface Place {
	key: string;
	scroll: number;
	offset: number;
}
let place: Place | null = null;
const entry = (): Entry | null => history.state;
/** While the browser is on its way back: what to put in the entry it lands on, if not what is there. */
let going: { to: View | null; timer: ReturnType<typeof setTimeout> } | null =
	null;

function goBack(steps: number, to: View | null = null): void {
	// The timer is for a browser that never says it arrived, so the buttons can't stay dead.
	const timer = setTimeout(() => {
		going = null;
	}, 1000);
	going = { to, timer };
	history.go(-steps);
}

/** Close what is on top, as a back swipe would. A second tap while the first is under way does nothing. */
function back(): void {
	if (!going && entry()?.depth) goBack(1);
}

/** Listeners run in the order they were added, so this runs once the one below has put the view on screen. */
const afterArriving = (then: () => void): void =>
	window.addEventListener("popstate", then, { once: true });

/** Open something over what is on show. */
function push(over: Partial<View>): void {
	if (going) {
		afterArriving(() => push(over));
		return;
	}
	// Already open: a second tap, made before the first could open it.
	if (
		(Object.keys(over) as (keyof View)[]).every((k) => current[k] === over[k])
	)
		return;
	const depth = (entry()?.depth ?? 0) + 1;
	show({ ...current, ...over });
	history.pushState({ ...current, depth, place } satisfies Entry, "");
}

/** Change what is on show without a new entry to go back through. */
function replace(view: Partial<View>): void {
	if (going && !going.to) {
		afterArriving(() => replace(view));
		return;
	}
	show({ ...current, ...view });
	if (going) going.to = current;
	else
		history.replaceState(
			{ ...current, depth: entry()?.depth ?? 0, place } satisfies Entry,
			"",
		);
}

/** Close everything and list a feed's articles, or all. */
function showList(feed: string | null): void {
	// On the way back by one step, there may be more to go once it arrives.
	if (going && !going.to) {
		afterArriving(() => showList(feed));
		return;
	}
	const depth = entry()?.depth ?? 0;
	if (!going && depth) goBack(depth, { ...LIST, feed });
	replace({ ...LIST, feed });
}

window.addEventListener("popstate", () => {
	const to = going?.to;
	clearTimeout(going?.timer);
	going = null;
	replace(to ?? entry() ?? LIST);
});

/** How far the list and the article were scrolled when the menu covered them. */
let covered = { list: 0, article: 0 };
const itemButton = (key: string) =>
	[...document.querySelectorAll<HTMLElement>("#items .item")].find(
		(button) => button.dataset.key === key,
	);

/** Put a view on screen. History may name a feed or article that is gone since; the list stands in for those. */
function show(view: View): void {
	const before = current;
	// Wide screens show the list beside the article, where it keeps its own place.
	const listWasHidden = !$("#articles").getClientRects().length;
	const feed = state.feeds.some((f) => f.url === view.feed) ? view.feed : null;
	const item = view.item && state.items[view.item] ? view.item : null;
	if (item && !before.item) {
		const button = itemButton(item);
		if (button)
			place = {
				key: item,
				scroll: $("#articles").scrollTop,
				offset: button.offsetTop,
			};
		else if (place?.key !== item) place = null;
	}
	if (view.menu && !before.menu)
		covered = {
			list: $("#articles").scrollTop,
			article: $("#reader").scrollTop,
		};
	current = { feed, item, menu: view.menu, settings: view.settings };
	document.body.classList.toggle("menu-open", current.menu);
	$("#menu").setAttribute("aria-expanded", String(current.menu));
	// The menu and settings only cover the page: rebuilding it would hide the images the reader asked to see.
	if (feed !== before.feed || item !== before.item) render();

	const dialog = $("#settings") as HTMLDialogElement;
	if (current.settings && !dialog.open) {
		fillSettings();
		dialog.showModal();
	} else if (!current.settings && dialog.open) dialog.close();

	if (feed !== before.feed) $("#articles").scrollTop = 0;
	else if (listWasHidden && before.item && !item && place) {
		const button = itemButton(place.key);
		$("#articles").scrollTop =
			place.scroll + (button ? button.offsetTop - place.offset : 0);
		button?.focus({ preventScroll: true });
	}
	if (item !== before.item) $("#reader").scrollTop = 0;
	// Closing the menu hides whatever had focus, so hand it to the button, which stays.
	if (before.menu && !current.menu) {
		$("#menu").focus();
		if (feed === before.feed && item === before.item) {
			$("#articles").scrollTop = covered.list;
			$("#reader").scrollTop = covered.article;
		}
	}
}

function feedButton(
	url: string | null,
	title: string,
	unread: number,
	error: string | null = null,
): HTMLElement {
	const button = el(
		"button",
		{
			type: "button",
			className: `feed${current.feed === url ? " current" : ""}`,
			title,
		},
		el("span", { className: "feed-title", textContent: title }),
		...(error
			? [el("span", { className: "failed", textContent: "Not updated" })]
			: []),
		el("span", {
			className: "count",
			textContent: unread ? String(unread) : "",
		}),
	);
	button.addEventListener("click", () => {
		($("#failures") as HTMLDetailsElement).open = error !== null;
		showList(url);
	});
	return el("li", {}, button);
}

function renderReader(): void {
	const reader = $("#reader");
	const item = current.item ? state.items[current.item] : undefined;
	if (!item || !current.item) {
		reader.replaceChildren(
			el("p", { className: "empty", textContent: "Pick an article." }),
		);
		document.body.classList.remove("reading");
		return;
	}
	const key = current.item;
	const feed = state.feeds.find((f) => f.url === item.feed);
	const heading = el(
		"h1",
		{},
		item.link
			? el("a", {
					href: item.link,
					target: "_blank",
					rel: "noopener noreferrer",
					textContent: item.title,
				})
			: item.title,
	);
	const meta = el("p", {
		className: "meta",
		textContent: [feed?.title, item.author, dateText(item.published)]
			.filter(Boolean)
			.join(" · "),
	});
	const body = el("div", { className: "content" });
	body.innerHTML = sanitize(item.html, window, {
		base: item.link ?? item.feed,
		images: state.settings.images,
	});
	const actions = el("div", { className: "actions" });
	const backButton = el("button", {
		type: "button",
		className: "back",
		textContent: "← Back",
	});
	backButton.addEventListener("click", back);
	const unread = el("button", { type: "button", textContent: "Mark unread" });
	unread.addEventListener("click", () =>
		update(store.markRead(state, key, false)),
	);
	actions.append(backButton, unread);
	const placeholders = body.querySelectorAll<HTMLImageElement>(
		`img.${IMAGE_PLACEHOLDER_CLASS}`,
	);
	if (placeholders.length) {
		const show = el("button", {
			type: "button",
			textContent: `Show ${placeholders.length} image${placeholders.length > 1 ? "s" : ""}`,
		});
		show.addEventListener("click", () => {
			for (const img of placeholders) {
				const src = img.dataset.freadSrc;
				if (src?.startsWith("http")) img.src = src;
				img.classList.remove(IMAGE_PLACEHOLDER_CLASS);
			}
			show.remove();
		});
		actions.append(show);
	}
	const summary = el("div", { className: "summary" });
	if (item.summary)
		summary.append(
			el("p", { textContent: item.summary.text }),
			el("p", {
				className: "meta",
				textContent: `Summary by ${item.summary.model}; it may be wrong.`,
			}),
		);
	if (state.settings.summaries.enabled) {
		const button = el("button", {
			type: "button",
			textContent: item.summary ? "Summarize again" : "Summarize",
		});
		button.addEventListener("click", () => summarizeItem(key, button));
		actions.append(button);
	}
	reader.replaceChildren(heading, meta, actions, summary, body);
	document.body.classList.add("reading");
}

function open(key: string): void {
	if (going) {
		afterArriving(() => open(key));
		return;
	}
	// On wide screens the list stays beside the article: the next one takes the last one's entry.
	if (current.item) replace({ item: key });
	else push({ item: key });
	update(store.markRead(state, key));
}

async function summarizeItem(
	key: string,
	button: HTMLButtonElement,
): Promise<void> {
	const item = state.items[key];
	const { role, apiKey } = state.settings.summaries;
	if (!item || !apiKey) {
		status("Add an OpenRouter key in settings to summarize.");
		return;
	}
	button.disabled = true;
	status("Summarizing…");
	working++;
	try {
		const text = await summarize(item, role, apiKey);
		update(
			store.setSummary(state, key, {
				text,
				model: ROLES[role] ?? role,
				at: new Date().toISOString(),
			}),
		);
		status("");
	} catch (error) {
		status(`Summary failed: ${(error as Error).message}`);
		button.disabled = false;
	} finally {
		working--;
	}
}

// Fetching

async function refresh(urls = state.feeds.map((f) => f.url)): Promise<void> {
	if (!navigator.onLine) {
		status("Offline: showing saved articles.", true);
		return;
	}
	let done = 0;
	const queue = [...urls];
	let failed = 0;
	const fetchOne = async (url: string): Promise<void> => {
		try {
			const feed = await fetchFeed(url, state.settings.proxy);
			update(store.mergeFeed(state, url, feed, new Date().toISOString()));
		} catch (error) {
			// Added by its web page's address: follow the page to its feed, once.
			const known = state.feeds.find((f) => f.url === url);
			if (error instanceof PageError && error.feed && !known?.fetchedAt) {
				const found = error.feed;
				const onShow = current.feed === url;
				state = store.moveFeed(state, url, found);
				save();
				if (onShow) replace({ feed: found, item: null });
				else render();
				try {
					const feed = await fetchFeed(found, state.settings.proxy);
					update(store.mergeFeed(state, found, feed, new Date().toISOString()));
					return;
				} catch (second) {
					update(store.feedFailed(state, found, (second as Error).message));
				}
			} else update(store.feedFailed(state, url, (error as Error).message));
			failed++;
		}
	};
	const worker = async () => {
		for (let url = queue.shift(); url; url = queue.shift()) {
			await fetchOne(url);
			status(`Fetched ${++done} of ${urls.length} feeds.`);
		}
	};
	await Promise.all(Array.from({ length: Math.min(4, urls.length) }, worker));
	if (failed && urls.length === 1)
		($("#failures") as HTMLDetailsElement).open = true;
	status(
		failed
			? `${failed} feed${failed > 1 ? "s" : ""} couldn't be updated; ${store.failures(state, current.feed).size ? "the reasons are above the articles" : "All articles says why"}.`
			: "Up to date.",
		true,
	);
}

// Controls

function wire(): void {
	$("#add").addEventListener("submit", async (event) => {
		event.preventDefault();
		const input = $("#add-url") as HTMLInputElement;
		let url: string;
		try {
			url = normalizeFeedUrl(input.value);
		} catch (error) {
			status((error as Error).message);
			return;
		}
		input.value = "";
		update(
			store.addFeeds(state, [{ url, title: url, site: null, folder: null }]),
		);
		showList(url);
		await refresh([url]);
	});
	$("#menu").addEventListener("click", () =>
		current.menu ? back() : push({ menu: true }),
	);
	document.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && current.menu && !current.settings) back();
	});
	$("#refresh").addEventListener("click", () => refresh());
	$("#mark-all").addEventListener("click", () =>
		update(store.markAllRead(state, current.feed)),
	);
	$("#unread-only").addEventListener("change", (event) =>
		update({
			...state,
			settings: {
				...state.settings,
				unreadOnly: (event.target as HTMLInputElement).checked,
			},
		}),
	);
	$("#import").addEventListener("change", async (event) => {
		const file = (event.target as HTMLInputElement).files?.[0];
		if (!file) return;
		working++;
		try {
			const subs = parseOpml(await file.text());
			update(store.addFeeds(state, subs));
			showList(current.feed);
			status(`Imported ${subs.length} subscriptions.`);
			await refresh(subs.map((s) => s.url));
		} catch (error) {
			status(`Import failed: ${(error as Error).message}`);
		} finally {
			working--;
		}
	});
	$("#export").addEventListener("click", () => {
		const blob = new Blob([toOpml(store.subscriptions(state))], {
			type: "text/x-opml",
		});
		const link = el("a", {
			href: URL.createObjectURL(blob),
			download: "fread-subscriptions.opml",
		});
		link.click();
		URL.revokeObjectURL(link.href);
	});
	const dialog = $("#settings") as HTMLDialogElement;
	$("#open-settings").addEventListener("click", () => push({ settings: true }));
	$("#cancel-settings").addEventListener("click", () => dialog.close());
	// Saved, cancelled, or Escape; when going back closed it, there is nothing left to go back from.
	// The event comes a moment later, when settings may already be open again.
	dialog.addEventListener("close", () => {
		if (current.settings && !dialog.open) back();
	});
	$("#settings-form").addEventListener("submit", () => readSettings());
	const roles = $("#summary-role") as HTMLSelectElement;
	roles.replaceChildren(
		...Object.entries(ROLES).map(([role, model]) =>
			el("option", {
				value: role,
				textContent: `${role} (${model.replace(/^openrouter\//, "")})`,
			}),
		),
	);
	$("#remove-feed").addEventListener("click", () => {
		if (current.feed && confirm("Remove this feed and its saved articles?")) {
			state = store.removeFeed(state, current.feed);
			save();
			showList(null);
		}
	});
	window.addEventListener("online", () => refresh());
}

function fillSettings(): void {
	const s = state.settings;
	($("#theme") as HTMLSelectElement).value = s.theme;
	($("#proxy") as HTMLInputElement).value = s.proxy ?? "";
	($("#images") as HTMLInputElement).checked = s.images;
	($("#summaries") as HTMLInputElement).checked = s.summaries.enabled;
	($("#summary-role") as HTMLSelectElement).value = s.summaries.role;
	($("#api-key") as HTMLInputElement).value = s.summaries.apiKey ?? "";
	($("#remove-feed") as HTMLButtonElement).disabled = !current.feed;
}

function readSettings(): void {
	const proxy = ($("#proxy") as HTMLInputElement).value.trim();
	const apiKey = ($("#api-key") as HTMLInputElement).value.trim();
	update({
		...state,
		settings: {
			...state.settings,
			theme: ($("#theme") as HTMLSelectElement).value as store.Theme,
			proxy: proxy || null,
			images: ($("#images") as HTMLInputElement).checked,
			summaries: {
				enabled: ($("#summaries") as HTMLInputElement).checked,
				role: ($("#summary-role") as HTMLSelectElement).value,
				apiKey: apiKey || null,
			},
		},
	});
}

/**
 * Show a new version as soon as its worker takes over, even if that was before this script ran: the worker says which
 * version it is, and the page has its own in its HTML. An app left open looks for one whenever it comes back into view.
 * Only a list at its top is reloaded, where nothing is lost: an article being read stays, and the update waits.
 */
function followUpdates(): void {
	if (!("serviceWorker" in navigator)) return;
	const worker = navigator.serviceWorker;
	// None on a page from before there was one, which this script can meet when its worker takes over mid-load.
	const own = $<HTMLMetaElement | null>('meta[name="version"]')?.content;
	let newer: string | null = null;
	const askVersion = () => worker.controller?.postMessage("version");
	const reload = async () => {
		// Until nothing more was queued while waiting.
		let last: Promise<void>;
		do {
			last = saving;
			await last;
		} while (last !== saving);
		const busy =
			!saved ||
			current.item ||
			current.menu ||
			current.settings ||
			working ||
			$("#articles").scrollTop > 0 ||
			($("#add-url") as HTMLInputElement).value;
		// Once for each version, so a page that still differs, such as one read past a lost cache, can't reload for ever.
		if (!newer || busy || sessionStorage.getItem(RELOADED) === newer) return;
		sessionStorage.setItem(RELOADED, newer);
		location.reload();
	};
	worker.addEventListener("message", (event) => {
		const { version } = event.data;
		newer = version === own ? null : version;
		reload();
	});
	worker.addEventListener("controllerchange", askVersion);
	askVersion();
	const registering = worker.register("sw.js").catch(() => undefined);
	document.addEventListener("visibilitychange", async () => {
		if (document.visibilityState !== "visible") return;
		askVersion();
		(await registering)?.update().catch(() => {}); // offline, for one
	});
}

async function main(): Promise<void> {
	followUpdates(); // before the first wait, so no takeover is missed
	state = await load();
	wire(); // after it, or loading would undo a change made meanwhile
	// A reload keeps the browser's history, so come back to what was open.
	place = entry()?.place ?? null;
	replace(entry() ?? LIST);
	render();
	await refresh();
}

main();
