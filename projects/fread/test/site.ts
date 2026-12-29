// Test the built site in Chrome at the path GitHub Pages serves it from: it installs, reads a feed, and with
// the servers stopped still lists and opens the saved articles. At phone size the menu stays folded away, and a
// feed that failed says why without hovering. An update shows on the first visit after it. CI runs it before
// publishing.
// Usage: bun run test:site [<site folder holding fread/>]; CHROME names the browser (default google-chrome).
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const site = resolve(process.argv[2] ?? "_site");
const PREFIX = "/ageone/";
const FEED = join(import.meta.dir, "fixtures/xkcd.atom.xml");

function check(ok: unknown, what: string): void {
	if (!ok) throw new Error(`failed: ${what}`);
	console.log(`ok: ${what}`);
}

// A later release, served over the built one: the page's title tells them apart, and the worker is what the build
// makes for any change, itself with another version in it. A page made to wait asks for held.js before the app's own
// script, which the test can keep back. It comes from the feeds' origin: a request through the old worker would keep that
// worker in place for as long.
const released = new Map<string, { body: string; type: string }>();
let hold: Promise<void> | undefined;
function release(
	title: string,
	{ waits = false, old = [] as string[] } = {},
): void {
	const built = (file: string) =>
		readFileSync(join(site, "fread", file), "utf8");
	let html = built("index.html").replace(/<title>.*<\/title>/, () => {
		return `<title>${title}</title>`;
	});
	const other = `http://localhost:${feeds.port}`;
	if (waits)
		html = html
			.replace("script-src 'self'", `script-src 'self' ${other}`)
			.replace('name="version"', 'name="not-yet"') // as before pages told their version
			.replace("</title>", `</title><script src="${other}/held.js"></script>`);
	const before = /VERSION = "([0-9a-f]{12})"/.exec(built("sw.js"))?.[1];
	if (!before) throw new Error("no version in sw.js");
	const version = createHash("sha256").update(html).digest("hex").slice(0, 12);
	const files: [path: string, body: string, type: string][] = [
		["", html, "text/html"],
		["index.html", html, "text/html"],
		["app.js", built("app.js"), "text/javascript"],
		["styles.css", built("styles.css"), "text/css"],
		["sw.js", built("sw.js"), "text/javascript"],
	];
	for (const [path, body, type] of files)
		if (!old.includes(path))
			released.set(`${PREFIX}fread/${path}`, {
				body: body.replaceAll(before, version),
				type,
			});
}

// The site under its real path, and a feed on another origin that allows browser readers.
const app = Bun.serve({
	port: 0,
	fetch(request) {
		const path = decodeURIComponent(new URL(request.url).pathname);
		if (!path.startsWith(PREFIX) || path.includes(".."))
			return new Response("not found", { status: 404 });
		const next = released.get(path);
		if (next)
			return new Response(next.body, {
				headers: { "content-type": next.type, "cache-control": "max-age=600" },
			});
		let file = join(site, path.slice(PREFIX.length));
		if (existsSync(file) && statSync(file).isDirectory())
			file = join(file, "index.html");
		return existsSync(file)
			? new Response(Bun.file(file), {
					headers: { "cache-control": "max-age=600" }, // as GitHub Pages does
				})
			: new Response("not found", { status: 404 });
	},
});
const feeds = Bun.serve({
	port: 0,
	idleTimeout: 60,
	async fetch(request) {
		const { pathname } = new URL(request.url);
		if (pathname === "/held.js") {
			await hold;
			return new Response("", {
				headers: {
					"content-type": "text/javascript",
					"cache-control": "no-store",
				},
			});
		}
		return pathname === "/blog"
			? new Response(
					'<!doctype html><link rel="alternate" type="application/atom+xml" href="/blog.xml">',
					{ headers: { "access-control-allow-origin": "*" } },
				)
			: new Response(readFileSync(FEED), {
					headers: {
						"content-type": "application/atom+xml",
						"access-control-allow-origin": "*",
					},
				});
	},
});
// A site that is up but gives no permission to browser readers, as many are.
const blocked = Bun.serve({
	port: 0,
	fetch: () => new Response(readFileSync(FEED)),
});
const page = `http://localhost:${app.port}${PREFIX}fread/`;
const feed = `http://localhost:${feeds.port}/atom.xml`;

// Chrome, driven over the DevTools protocol so the test adds no dependency.
const profile = mkdtempSync(join(tmpdir(), "fread-chrome-"));
const chrome = Bun.spawn(
	[
		process.env.CHROME ?? "google-chrome",
		"--headless=new",
		"--no-first-run",
		"--remote-debugging-port=0",
		`--user-data-dir=${profile}`,
		"about:blank",
	],
	{ stdout: "ignore", stderr: Bun.file(join(profile, "stderr.txt")) },
);

async function until<T>(
	what: string,
	probe: () => T | Promise<T>,
	seconds = 15,
): Promise<NonNullable<T>> {
	for (let i = 0; i < seconds * 10; i++) {
		const value = await probe();
		if (value) return value as NonNullable<T>;
		await Bun.sleep(100);
	}
	throw new Error(`timed out: ${what}`);
}

async function run(): Promise<void> {
	const portFile = join(profile, "DevToolsActivePort");
	// A busy CI machine can take far longer than 15 seconds to start Chrome for the first time.
	const port = await until(
		"Chrome starts",
		() => {
			if (chrome.exitCode !== null)
				throw new Error(
					`Chrome stopped: ${readFileSync(join(profile, "stderr.txt"), "utf8")}`,
				);
			return (
				existsSync(portFile) && readFileSync(portFile, "utf8").split("\n")[0]
			);
		},
		60,
	);
	const target = (await until("Chrome opens a tab", async () => {
		const response = await fetch(`http://127.0.0.1:${port}/json/list`);
		const tabs = (await response.json()) as { type: string }[];
		return tabs.find((tab) => tab.type === "page");
	})) as unknown as { webSocketDebuggerUrl: string };
	const socket = new WebSocket(target.webSocketDebuggerUrl);
	await new Promise((done, fail) => {
		socket.onopen = done;
		socket.onerror = fail;
	});

	const requests: string[] = [];
	const errors: string[] = [];
	const waiting = new Map<number, (message: Reply) => void>();
	type Reply = {
		id?: number;
		method?: string;
		// biome-ignore lint/suspicious/noExplicitAny: protocol messages are untyped here
		params?: any;
		// biome-ignore lint/suspicious/noExplicitAny: protocol messages are untyped here
		result?: any;
		error?: { message: string };
	};
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data)) as Reply;
		if (message.id) waiting.get(message.id)?.(message);
		else if (message.method === "Network.requestWillBeSent")
			requests.push(message.params.request.url);
		else if (message.method === "Runtime.exceptionThrown")
			errors.push(JSON.stringify(message.params.exceptionDetails));
		else if (
			message.method === "Log.entryAdded" &&
			message.params.entry.level === "error"
		)
			errors.push(`${message.params.entry.text} ${message.params.entry.url}`);
	};
	let id = 0;
	const send = async (method: string, params: object = {}) => {
		const reply = await new Promise<Reply>((done) => {
			waiting.set(++id, done);
			socket.send(JSON.stringify({ id, method, params }));
		});
		if (reply.error) throw new Error(`${method}: ${reply.error.message}`);
		return reply.result;
	};
	const evaluate = async (expression: string) => {
		const { result, exceptionDetails } = await send("Runtime.evaluate", {
			expression,
			awaitPromise: true,
			returnByValue: true,
		});
		if (exceptionDetails)
			throw new Error(`${expression}: ${JSON.stringify(exceptionDetails)}`);
		return result.value;
	};
	const listed = () =>
		evaluate(
			"[...document.querySelectorAll('#items .item-title')].map((n) => n.textContent)",
		) as Promise<string[]>;
	const openFirst = async () => {
		await evaluate("document.querySelector('#items button.item').click()");
		return evaluate("document.querySelector('#reader').textContent");
	};

	for (const domain of ["Page", "Network", "Runtime", "Log"])
		await send(`${domain}.enable`);
	await send("Page.navigate", { url: page });
	const scope = await until("the service worker takes over", () =>
		evaluate(
			`location.href === ${JSON.stringify(page)} && navigator.serviceWorker.controller &&
				document.querySelector("#items").childElementCount
				? navigator.serviceWorker.ready.then((r) => r.scope) : null`,
		),
	);
	check(scope === page, `the service worker covers only ${page}`);

	const manifest = await send("Page.getAppManifest");
	check(
		manifest.url === `${page}manifest.webmanifest` && !manifest.errors.length,
		"the manifest loads without errors",
	);
	const { installabilityErrors } = await send("Page.getInstallabilityErrors");
	check(
		!installabilityErrors.length,
		`Chrome can install it ${JSON.stringify(installabilityErrors)}`,
	);

	await evaluate(
		`document.querySelector('#add-url').value = ${JSON.stringify(feed)};
		document.querySelector('#add').requestSubmit()`,
	);
	const online = await until("the feed's articles show", async () => {
		const titles = await listed();
		return titles.length ? titles : null;
	});
	const article = await openFirst();
	check(article.includes(online[0]), `opens an article: ${online[0]}`);
	const strangers = requests.filter(
		(url) => !url.startsWith(page) && url !== feed && url !== "about:blank",
	);
	check(!strangers.length, `asks only the site and the feed ${strangers}`);
	check(!errors.length, `the console shows no errors ${errors}`);

	// An iPhone's size: the articles get the screen, and everything else is behind the menu button.
	const phone = (height: number) =>
		send("Emulation.setDeviceMetricsOverride", {
			width: 390,
			height,
			deviceScaleFactor: 3,
			mobile: true,
		});
	await phone(844);
	await send("Emulation.setTouchEmulationEnabled", { enabled: true });
	const visible = (selector: string) =>
		evaluate(
			`document.querySelector(${JSON.stringify(selector)}).checkVisibility()`,
		);
	await evaluate("document.querySelector('.back').click()");
	await until("Back returns to the list", () => visible("#articles"));
	const top = await evaluate(
		"document.querySelector('#items').getBoundingClientRect().top",
	);
	check(
		top < 80 && !(await visible("#feed-menu")),
		`on a phone the articles start ${top}px down, with the menu folded away`,
	);
	const add = async (url: string) => {
		await evaluate("document.querySelector('#menu').click()");
		await until("the menu button opens the menu", () => visible("#feed-menu"));
		await evaluate(
			`document.querySelector('#add-url').value = ${JSON.stringify(url)};
			document.querySelector('#add').requestSubmit()`,
		);
	};
	await add(`http://localhost:${blocked.port}/feed`);
	await until("the failed feed says why", async () =>
		(
			await evaluate(
				"document.querySelector('#reasons').checkVisibility() && document.querySelector('#reasons').textContent",
			)
		)
			?.toString()
			.includes("Only a proxy can get around that"),
	);
	check(!(await visible("#feed-menu")), "a blocked feed says why, in view");
	check(
		(await evaluate("document.activeElement.id")) === "menu",
		"closing the menu leaves focus on its button",
	);
	await add(`http://localhost:${feeds.port}/blog`);
	await until("a web page's address leads to its feed", async () =>
		(await listed()).some((title) => title === online[0]),
	);
	check(
		(await evaluate(
			"document.documentElement.scrollWidth <= innerWidth && document.querySelector('#failures').hidden",
		)) === true,
		"a web page's address leads to its feed, and nothing is wider than the phone",
	);
	// Going back in the browser, as an iPhone's edge swipe and Android's back do, closes what is on top.
	const goBack = () => evaluate("history.back()");
	const entries = await evaluate("history.length");
	for (let round = 0; round < 3; round++) {
		await evaluate(
			"document.querySelector('#articles').scrollTop = 40, document.querySelectorAll('#items button.item')[1].click()",
		);
		check(await visible("#reader"), "an article opens");
		await evaluate("document.querySelector('.content').dataset.same = 'yes'");
		await evaluate("document.querySelector('#menu').click()");
		check(await visible("#feed-menu"), "the menu opens over it");
		await evaluate("document.querySelector('#open-settings').click()");
		check(await visible("#settings"), "settings open over the menu");
		await goBack();
		await until(
			"going back closes settings",
			async () =>
				!(await visible("#settings")) && (await visible("#feed-menu")),
		);
		await goBack();
		await until("then the menu", () => visible("#reader"));
		check(
			await evaluate("document.querySelector('.content').dataset.same"),
			"the article under the menu is left as it was, images included",
		);
		await goBack();
		await until("then the article", () => visible("#articles"));
		check(
			(await evaluate("history.state.depth")) === 0 &&
				(await evaluate("document.querySelector('#articles').scrollTop")) ===
					(await evaluate(
						"Math.min(40, document.querySelector('#articles').scrollHeight - document.querySelector('#articles').clientHeight)",
					)),
			"going back ends at the list, scrolled as it was",
		);
	}
	// Taps that come before the browser has finished going back.
	await evaluate(
		`document.querySelector('#items button.item').click();
		document.querySelector('#menu').click();
		document.querySelector('#menu').click();
		document.querySelector('#feeds li:nth-child(2) button').click()`,
	);
	await until("picking a feed while the menu closes over an article", () =>
		evaluate(
			"history.state.depth === 0 && history.state.feed && !history.state.item",
		),
	);
	check(await visible("#articles"), "a feed picked in a hurry lists it");
	await evaluate(
		`document.querySelector('#items button.item').click();
		document.querySelector('#feeds button').click();
		document.querySelector('#menu').click();
		document.querySelector('#menu').click()`,
	);
	await until("the menu opens after the list", () => visible("#feed-menu"));
	await goBack();
	await until("one step back closes it", () => visible("#articles"));
	check(
		(await evaluate("history.state.depth")) === 0,
		"a double tap opens the menu once",
	);
	check(
		(await evaluate("history.length")) <= entries + 3,
		"opening and closing doesn't pile up history",
	);
	// Only Save saves: not Cancel, and not going back.
	const draft = async (text: string, leave: string) => {
		await evaluate(
			`document.querySelector('#open-settings').click();
			document.querySelector('#proxy').value = ${JSON.stringify(text)}`,
		);
		await evaluate(leave);
		await until("settings close", async () => !(await visible("#settings")));
		await until("the list is back", () =>
			evaluate("history.state.depth === 0"),
		);
		await evaluate("document.querySelector('#open-settings').click()");
		const kept = await evaluate("document.querySelector('#proxy').value");
		await goBack();
		await until("settings close", async () => !(await visible("#settings")));
		return kept;
	};
	const save = "document.querySelector('#settings button[value=save]').click()";
	check(
		(await draft("a", "history.back()")) === "" &&
			(await draft(
				"b",
				"document.querySelector('#cancel-settings').click()",
			)) === "",
		"going back and Cancel drop what was typed in settings",
	);
	check(
		(await draft("https://p.example/", save)) === "https://p.example/" &&
			(await draft("", save)) === "",
		"Save keeps it",
	);
	// iOS reloads pages it dropped to save memory; the way back still leads to the same spot.
	await phone(300);
	await evaluate(
		"document.querySelector('#articles').scrollTop = 100, document.querySelectorAll('#items button.item')[2].click(), window.beforeReload = true",
	);
	await send("Page.reload");
	await until("a reload comes back to the article", () =>
		evaluate(
			"!window.beforeReload && !!document.querySelector('#reader h1')",
		).catch(() => false),
	);
	await goBack();
	await until("and then to the list", () => visible("#articles"));
	const spot = await evaluate("document.querySelector('#articles').scrollTop");
	check(spot === 100, `after a reload, the list is where it was: ${spot}`);
	await phone(844);

	// An update: opening the app once is enough to get it.
	const title = () => evaluate("document.title").catch(() => ""); // "" while the page is being replaced
	const ready = async () => (await listed().catch(() => [])).length;
	await evaluate("document.querySelector('#articles').scrollTop = 0");
	release("fread, second release");
	await send("Page.reload");
	await until(
		"one visit after an update shows it",
		async () => (await title()) === "fread, second release",
	);
	await until("its articles show", ready);
	check(
		(await evaluate("caches.keys().then((keys) => keys.length)")) === 1,
		"the old version's files are gone",
	);
	// Left open, as an installed app is: it looks for an update when it comes back into view, and doesn't take away
	// an article being read to show it.
	const comeBack = () =>
		evaluate("document.dispatchEvent(new Event('visibilitychange'))");
	await openFirst();
	const before = await evaluate("caches.keys().then(String)");
	release("fread, third release");
	await comeBack();
	await until(
		"an app left open gets the next update",
		async () =>
			(await evaluate("caches.keys().then(String)").catch(() => before)) !==
			before,
	);
	await Bun.sleep(1000);
	check(
		(await title()) === "fread, second release" && (await visible("#reader")),
		"an update leaves an open article alone",
	);
	await goBack();
	await until("the list is back", () => visible("#articles"));
	await comeBack();
	await until(
		"the update shows once the list does",
		async () => (await title()) === "fread, third release",
	);
	await until("its articles show", ready);

	// Nothing is lost to an update: not a summary still on its way, here from a stand-in for the model,
	const summaries = (on: boolean) =>
		evaluate(
			`document.querySelector('#open-settings').click();
			document.querySelector('#summaries').checked = ${on};
			document.querySelector('#api-key').value = ${on ? "'test-key'" : "''"};
			document.querySelector('#settings button[value=save]').click()`,
		).then(() =>
			until("settings close", () => evaluate("history.state.depth === 0")),
		);
	const second = "document.querySelectorAll('#items button.item')[1].click()";
	const updated = async (name: string, how = {}) => {
		const old = await evaluate("caches.keys().then(String)");
		release(name, how);
		await comeBack();
		await until(
			`${name} arrives`,
			async () =>
				(await evaluate("caches.keys().then(String)").catch(() => old)) !== old,
		);
		await Bun.sleep(1000);
	};
	await summaries(true);
	await evaluate(
		`const network = window.fetch;
		window.fetch = (url, init) => String(url).includes("openrouter")
			? new Promise((done) => { window.answer = () => done(Response.json({ choices: [{ message: { content: "In short." } }] })); })
			: network(url, init);
		${second};
		[...document.querySelectorAll('#reader button')].find((b) => b.textContent === "Summarize").click()`,
	);
	await goBack();
	await until("the list is back", () => visible("#articles"));
	await updated("fread, fourth release");
	check(
		(await title()) === "fread, third release",
		"an update waits for a summary on its way",
	);
	await evaluate("window.answer()");
	await until("the summary is in", () =>
		evaluate("document.querySelector('#status').textContent === ''"),
	);
	await comeBack();
	await until(
		"the update shows after the summary",
		async () => (await title()) === "fread, fourth release",
	);
	await until("its articles show", ready);
	await evaluate(second);
	check(
		(await evaluate("document.querySelector('#reader').textContent")).includes(
			"In short.",
		),
		"the summary was kept",
	);
	await goBack();
	await until("the list is back", () => visible("#articles"));
	await summaries(false);

	// nor a change made while an earlier one is still being saved, here to a slow database,
	const slow = (until: string) =>
		`{ const open = IDBFactory.prototype.open;
		const ready = ${until};
		IDBFactory.prototype.open = function (...args) {
			const request = {};
			ready.then(() => setTimeout(() => {
				const real = open.apply(this, args);
				real.onupgradeneeded = () => { request.result = real.result; request.onupgradeneeded?.(); };
				real.onsuccess = () => { request.result = real.result; request.onsuccess(); };
			}, 200));
			return request;
		}; }`;
	await Bun.sleep(1000); // let the writes so far reach IndexedDB
	await evaluate(
		`${slow("new Promise((done) => { window.letGo = done; })")}
		document.querySelector('#unread-only').click()`,
	);
	await updated("fread, fifth release");
	await evaluate("document.querySelector('#unread-only').click(), letGo()");
	await until(
		"the update shows after the changes",
		async () => (await title()) === "fread, fifth release",
	);
	await until("its articles show", ready);
	check(
		!(await evaluate("document.querySelector('#unread-only').checked")),
		"the last change was kept",
	);

	// nor a change that couldn't be saved, here because the disk is full,
	await evaluate(
		`window.put = IDBObjectStore.prototype.put;
		IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); };
		document.querySelector('#unread-only').click()`,
	);
	await updated("fread, full disk release");
	check(
		(await title()) === "fread, fifth release",
		"an update waits for a change that couldn't be saved",
	);
	await evaluate(
		`IDBObjectStore.prototype.put = window.put;
		document.querySelector('#unread-only').click()`,
	);
	await comeBack();
	await until(
		"the update shows once it could",
		async () => (await title()) === "fread, full disk release",
	);
	await until("its articles show", ready);

	// nor a file still being imported,
	const subscriptions = () =>
		evaluate("document.querySelectorAll('#feeds .feed').length");
	const count = await subscriptions();
	await evaluate(
		`{ const file = new File(['<opml><body><outline text="Imported" xmlUrl="${feed}?imported"/></body></opml>'], "feeds.opml");
		file.text = () => new Promise((done) => { window.readFile = async () => done(await Blob.prototype.text.call(file)); });
		const input = document.querySelector('#import');
		Object.defineProperty(input, "files", { value: [file] });
		input.dispatchEvent(new Event("change")); }`,
	);
	await updated("fread, import release");
	check(
		(await title()) === "fread, full disk release",
		"an update waits for an import",
	);
	await evaluate("window.readFile()");
	await until(
		"the import finishes",
		async () => (await subscriptions()) === count + 1,
	);
	await Bun.sleep(1000); // its articles
	await comeBack();
	await until(
		"the update shows after the import",
		async () => (await title()) === "fread, import release",
	);
	await until("its articles show", ready);
	check((await subscriptions()) === count + 1, "the import was kept");

	// and an update that takes over while the app is still opening isn't missed.
	const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", {
		source: slow(`new Promise((done) => {
			navigator.serviceWorker.addEventListener("controllerchange", done);
			setTimeout(done, 5000);
		})`),
	});
	release("fread, sixth release");
	await send("Page.reload");
	await until(
		"an update during startup shows",
		async () => (await title()) === "fread, sixth release",
	);
	await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
	await until("its articles show", ready);

	// Not even one that takes over after the page has loaded but before the app has started.
	await updated("fread, seventh release", { waits: true });
	await comeBack().catch(() => {}); // the page may be on its way already
	await until(
		"the seventh release shows",
		async () => (await title()) === "fread, seventh release",
	);
	await until("its articles show", ready);
	await Bun.sleep(1000); // without a version, it reloads once more
	const { promise, resolve: letGo } = Promise.withResolvers<void>();
	hold = promise;
	const seventh = await evaluate("caches.keys().then(String)");
	release("fread, eighth release");
	await evaluate("window.beforeReload = true");
	await send("Page.reload");
	await until("the page waits for its script", () =>
		evaluate(
			"!window.beforeReload && document.readyState === 'loading' && document.title",
		).catch(() => false),
	);
	await evaluate(
		"navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => {})",
	);
	await until("the update takes over", () =>
		evaluate(
			`navigator.serviceWorker.controller?.state === "activated" &&
				caches.keys().then((keys) => keys.length === 1 && String(keys) !== ${JSON.stringify(seventh)})`,
		),
	);
	check(
		(await title()) === "fread, seventh release",
		"the page is still the old one when the app starts",
	);
	letGo();
	await until(
		"an update from before the app started shows",
		async () => (await title()) === "fread, eighth release",
	);
	await until("its articles show", ready);

	// A release caught half published, with a file still from the last one, waits until it is whole.
	const eighth = await evaluate(
		"document.querySelector('meta[name=version]').content",
	);
	for (const old of ["", "index.html", "app.js", "styles.css"]) {
		// Its own title, and so its own version, or a worker refused before would not be new.
		const name = `fread, release with an old "${old || "./"}"`;
		const keys = await evaluate("caches.keys().then(String)");
		release(name, { old: [old] });
		const end = await evaluate(
			`navigator.serviceWorker.getRegistration().then((r) => new Promise((done) => {
				r.addEventListener("updatefound", () => {
					const worker = r.installing;
					worker.addEventListener("statechange", () => {
						if (["redundant", "activated"].includes(worker.state)) done(worker.state);
					});
				}, { once: true });
				r.update().catch((error) => done(String(error)));
				setTimeout(() => done("no answer"), 15_000);
			}))`,
		);
		check(
			end === "redundant" &&
				(await evaluate("caches.keys().then(String)")) === keys &&
				(await evaluate(
					"document.querySelector('meta[name=version]').content",
				)) === eighth,
			`${name} changes nothing and leaves nothing behind: ${end}`,
		);
	}
	release("fread, ninth release");
	await comeBack();
	await until(
		"the whole release shows",
		async () => (await title()) === "fread, ninth release",
	);
	await until("its articles show", ready);

	const saved = await evaluate(
		"document.querySelector('#feeds button').click(), [...document.querySelectorAll('#items .item-title')].map((n) => n.textContent)",
	);
	await Bun.sleep(1000); // let the last write reach IndexedDB

	// Offline for real: nothing answers any more, and the browser's own HTTP cache is emptied.
	app.stop(true);
	feeds.stop(true);
	blocked.stop(true);
	await send("Network.clearBrowserCache");
	await send("Network.emulateNetworkConditions", {
		offline: true,
		latency: 0,
		downloadThroughput: -1,
		uploadThroughput: -1,
	});
	await evaluate("window.beforeReload = true");
	await send("Page.reload");
	const offline = await until("the articles show offline", async () => {
		const titles = await evaluate("!window.beforeReload")
			.then((reloaded) => (reloaded ? listed() : []))
			.catch(() => []); // the page is being replaced
		return titles.length ? titles : null;
	});
	check(
		JSON.stringify(offline) === JSON.stringify(saved),
		`lists all ${offline.length} saved articles offline`,
	);
	check((await openFirst()) === article, "opens the same article offline");
}

try {
	await run();
} finally {
	chrome.kill();
	app.stop(true);
	feeds.stop(true);
	blocked.stop(true);
}
process.exit(0);
