// Test the built app in Chrome at the path GitHub Pages serves it from: it installs, keeps its data, works with the
// server gone, moves to a new version on the launch after the one that downloads it, restores a backup on a
// device that has none of the data, and loses nothing when two tabs write or storage fails. CI runs it before publishing.
// Usage: bun run test:site [<site folder holding simplefit/>]; CHROME names the browser (default google-chrome).
import {
	cpSync,
	existsSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const PREFIX = "/ageone/";
const work = mkdtempSync(join(tmpdir(), "simplefit-"));

function check(ok: unknown, what: string): void {
	if (!ok) throw new Error(`failed: ${what}`);
	console.log(`ok: ${what}`);
}

// The next release: every file the page loads says so, which shows if two releases are ever mixed.
// As when GitHub Pages publishes, the files of the release before are gone from the site.
const site = resolve(process.argv[2] ?? "_site");
const nextSite = join(work, "next");
const built = (folder: string, file: string) => join(folder, "simplefit", file);
const version =
	/VERSION = "([0-9a-f]{12})"/.exec(
		readFileSync(built(site, "sw.js"), "utf8"),
	)?.[1] ?? "";
check(version, `the build has a version: ${version}`);
cpSync(built(site, ""), built(nextSite, ""), { recursive: true });
const release = (
	from: string,
	to: string,
	mark: (text: string) => string = (text) => text,
) => {
	const text = readFileSync(built(nextSite, from), "utf8");
	rmSync(built(nextSite, from));
	writeFileSync(built(nextSite, to), mark(text).replaceAll(version, "next"));
};
release("index.html", "index.html", (html) =>
	html.replace("<html ", '<html data-html="next" '),
);
release(
	`app.${version}.js`,
	"app.next.js",
	(js) => `${js}\ndocument.documentElement.dataset.js = "next";`,
);
release(
	`styles.${version}.css`,
	"styles.next.css",
	(css) => `${css}\nhtml { --css: next; }`,
);
release("sw.js", "sw.js");

// A release that fails to publish whole: its worker asks for files that aren't there.
const brokenSite = join(work, "broken");
cpSync(built(site, ""), built(brokenSite, ""), { recursive: true });
writeFileSync(
	built(brokenSite, "sw.js"),
	readFileSync(built(site, "sw.js"), "utf8").replaceAll(version, "broken"),
);

const served = new Set<string>();
const serve = (folder: string, port = 0) =>
	Bun.serve({
		port,
		fetch(request) {
			const path = decodeURIComponent(new URL(request.url).pathname);
			served.add(path.slice(path.lastIndexOf("/") + 1));
			if (!path.startsWith(PREFIX) || path.includes(".."))
				return new Response("not found", { status: 404 });
			let file = join(folder, path.slice(PREFIX.length));
			if (existsSync(file) && statSync(file).isDirectory())
				file = join(file, "index.html");
			return existsSync(file)
				? new Response(Bun.file(file), {
						headers: { "cache-control": "max-age=600" }, // as GitHub Pages does
					})
				: new Response("not found", { status: 404 });
		},
	});
let server = serve(site);
const port = server.port;
const page = `http://localhost:${port}${PREFIX}simplefit/`;

// Chrome, driven over the DevTools protocol so the test adds no dependency.
const profile = join(work, "chrome");
const log = join(work, "chrome.txt");
const chrome = Bun.spawn(
	[
		process.env.CHROME ?? "google-chrome",
		"--headless=new",
		"--no-first-run",
		"--remote-debugging-port=0",
		`--user-data-dir=${profile}`,
		"about:blank",
	],
	{ stdout: "ignore", stderr: Bun.file(log) },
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
	const debugPort = await until(
		"Chrome starts",
		() => {
			if (chrome.exitCode !== null)
				throw new Error(`Chrome stopped: ${readFileSync(log, "utf8")}`);
			return (
				existsSync(portFile) && readFileSync(portFile, "utf8").split("\n")[0]
			);
		},
		60,
	);
	const tab = await until("Chrome opens a tab", async () => {
		const response = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
		const tabs = (await response.json()) as {
			type: string;
			webSocketDebuggerUrl: string;
		}[];
		return tabs.find((t) => t.type === "page");
	});
	const socket = new WebSocket(tab.webSocketDebuggerUrl);
	await new Promise((done, fail) => {
		socket.onopen = done;
		socket.onerror = fail;
	});

	type Reply = {
		id?: number;
		method?: string;
		// biome-ignore lint/suspicious/noExplicitAny: protocol messages are untyped here
		params?: any;
		// biome-ignore lint/suspicious/noExplicitAny: protocol messages are untyped here
		result?: any;
		error?: { message: string };
	};
	const requests: string[] = [];
	const errors: string[] = [];
	const choosers: number[] = [];
	const waiting = new Map<number, (message: Reply) => void>();
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data)) as Reply;
		if (message.id) {
			const answer = waiting.get(message.id);
			waiting.delete(message.id);
			if (typeof answer === "function") answer(message);
		} else if (message.method === "Network.requestWillBeSent")
			requests.push(message.params.request.url);
		else if (message.method === "Runtime.exceptionThrown")
			errors.push(JSON.stringify(message.params.exceptionDetails));
		else if (message.method === "Page.fileChooserOpened")
			choosers.push(message.params.backendNodeId);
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
			userGesture: true,
		});
		if (exceptionDetails)
			throw new Error(`${expression}: ${JSON.stringify(exceptionDetails)}`);
		return result.value;
	};
	/** Close the app and open it again. */
	const launch = async () => {
		await send("Page.navigate", { url: "about:blank" });
		await send("Page.navigate", { url: page });
		await until("the app shows", () =>
			evaluate(
				`location.href === ${JSON.stringify(page)} && !!document.querySelector("#next")?.textContent`,
			).catch(() => false),
		);
	};
	const text = (selector: string): Promise<string> =>
		evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`);
	const stored = (): Promise<string> =>
		evaluate(`localStorage.getItem("simplefit")`);
	/** Oldest first. */
	const cacheNames = (): Promise<string> =>
		evaluate("caches.keys().then((keys) => keys.join())");
	/** Whether no version is still downloading or waiting to take over. */
	const settled = (): Promise<boolean> =>
		evaluate(
			`navigator.serviceWorker.getRegistration().then((r) =>
				!r.installing && !r.waiting && r.active.state === "activated")`,
		);
	/** Which release each kind of file on the page came from. */
	const running = (): Promise<string> =>
		evaluate(`[
			document.documentElement.dataset.html,
			document.documentElement.dataset.js,
			getComputedStyle(document.documentElement).getPropertyValue("--css").trim(),
		].map((from) => from || "first").join()`);

	for (const domain of ["Page", "Runtime", "DOM"])
		await send(`${domain}.enable`);
	// What an older version of this app, and another app on the same site, left in the browser.
	await send("Page.navigate", { url: new URL("/", page).href });
	await until("the site's origin opens", () =>
		evaluate(
			`location.pathname === "/" && caches.open("simplefit-older").then(() => caches.open("fread-any")).then(() => true)`,
		).catch(() => false),
	);
	await send("Network.enable");
	await launch();
	const scope = await until("the service worker takes over", () =>
		evaluate(
			`navigator.serviceWorker.controller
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

	const enter = (selector: string, value: string) =>
		evaluate(`{
			const input = document.querySelector(${JSON.stringify(selector)});
			input.value = ${JSON.stringify(value)};
			input.dispatchEvent(new Event("change", { bubbles: true }));
		}`);
	const add = async (kind: string, value: string) => {
		await enter("#log-kind", kind);
		await enter("#log-value", value);
		await evaluate(`document.querySelector("#log-form").requestSubmit()`);
	};
	await enter("[name=birthYear]", "1980");
	await add("rhr", "60");
	await add("zone2", "45");
	check(
		(await text("#entries")).includes("Zone 2: 45 min") &&
			(await text("#week")).includes("45 / 150 min") &&
			(await text("#zones")).includes("resting 60 bpm"),
		"logs entries, and the week and heart rate zones follow",
	);
	check(
		(await evaluate(
			`[...document.querySelectorAll("progress")].map((bar) => bar.ariaLabel).join()`,
		)) === "Zone 2,Zone 4,Strength",
		"names each progress bar for screen readers",
	);
	const data = await stored();

	// Airplane mode: nothing answers any more, and the browser's own HTTP cache is emptied.
	const offline = (on: boolean) =>
		send("Network.emulateNetworkConditions", {
			offline: on,
			latency: 0,
			downloadThroughput: -1,
			uploadThroughput: -1,
		});
	await server.stop(true);
	await send("Network.clearBrowserCache");
	await offline(true);
	await launch();
	check(
		(await stored()) === data &&
			(await text("#entries")).includes("Zone 2: 45 min") &&
			(await running()) === "first,first,first",
		"opens in airplane mode with its data",
	);
	await add("strength", "1");
	const later = await stored();
	check(later !== data, "and logs there too");

	// A release that can't be downloaded whole changes nothing.
	await offline(false);
	server = serve(brokenSite, port);
	await launch();
	await until(
		"the broken version is tried and dropped",
		() => served.has("app.broken.js") && settled(),
	);
	check(
		(await running()) === "first,first,first" && (await stored()) === later,
		"a release with files missing changes nothing",
	);
	await server.stop(true);

	// A new version is published.
	server = serve(nextSite, port);
	await launch();
	// Chrome lets the old version's worker finish first, which can take it the 30 seconds it waits when idle.
	await until(
		"the new version downloads and takes over",
		async () =>
			(await cacheNames()).includes("simplefit-next") && (await settled()),
		60,
	);
	check(
		(await running()) === "first,first,first",
		"the launch that downloads a new version stays on the old one",
	);
	await launch();
	check(
		(await running()) === "next,next,next",
		"the next launch runs the new one, with no file from the old",
	);
	check((await stored()) === later, "the data is unchanged by the update");
	check(
		(await cacheNames()) === `fread-any,simplefit-${version},simplefit-next`,
		"files of versions before the last are gone, and other apps' files stay",
	);

	// Move to another device: export here, then import where there is nothing.
	const hidden = (selector: string) =>
		evaluate(
			`!document.querySelector(${JSON.stringify(selector)}).checkVisibility()`,
		);
	const downloads = join(work, "downloads");
	await send("Browser.setDownloadBehavior", {
		behavior: "allow",
		downloadPath: downloads,
	});
	check(!(await hidden("#backup-reminder")), "it asks for a first backup");
	await evaluate(`document.querySelector("#export").click()`);
	const backup = await until("the backup downloads", () =>
		existsSync(downloads)
			? readdirSync(downloads).find((name) => name.endsWith(".json"))
			: undefined,
	);
	check(await hidden("#backup-reminder"), "the reminder clears after export");
	const kept = await stored();
	await send("Storage.clearDataForOrigin", {
		origin: new URL(page).origin,
		storageTypes: "all",
	});
	await launch();
	check(!(await stored()), "another device starts empty");
	/** Import a file with the keyboard alone, up to the browser's own file dialog. */
	await send("Page.setInterceptFileChooserDialog", { enabled: true });
	const importFile = async (file: string) => {
		choosers.length = 0;
		await evaluate(`document.querySelector("#import-button").focus()`);
		for (const type of ["keyDown", "keyUp"])
			await send("Input.dispatchKeyEvent", {
				type,
				key: "Enter",
				code: "Enter",
				windowsVirtualKeyCode: 13,
				text: type === "keyDown" ? "\r" : "",
			});
		const backendNodeId = await until("the file dialog", () => choosers[0]);
		await send("DOM.setFileInputFiles", { backendNodeId, files: [file] });
	};
	await importFile(join(downloads, backup));
	await until("the backup is imported", stored);
	check(
		(await stored()) === kept && (await hidden("#backup-reminder")),
		"importing the backup there restores all of it",
	);

	await evaluate(
		`window.confirm = (question) => { window.asked = question; return false; }`,
	);
	await add("zone4", "4");
	const newer = await stored();
	await importFile(join(downloads, backup));
	const asked = await until("it asks first", () => evaluate("window.asked"));
	check(
		asked.startsWith("Replace everything") && (await stored()) === newer,
		"asks before a backup replaces anything, and no means no",
	);

	await enter("[name=maxHr]", "20");
	check((await stored()) === newer, "refuses a max heart rate of 20");
	await enter("[name=maxHr]", "");

	await send("Emulation.setDeviceMetricsOverride", {
		width: 320,
		height: 640,
		deviceScaleFactor: 1,
		mobile: true,
	});
	const sticksOut = await evaluate(`[...document.querySelectorAll("section *")]
		.filter((e) => {
			const card = e.closest("section");
			const padding = Number.parseFloat(getComputedStyle(card).paddingRight);
			return e.getBoundingClientRect().right > card.getBoundingClientRect().right - padding + 1;
		})
		.map((e) => e.outerHTML.slice(0, 80)).join()`);
	check(!sticksOut, `fits a phone 320 pixels wide ${sticksOut}`);
	await send("Emulation.clearDeviceMetricsOverride");

	// A second copy of the app logs, and this one logs before it can hear of that.
	await evaluate(`new Promise((done) => {
		const other = document.createElement("iframe");
		other.id = "other";
		other.src = location.href;
		other.onload = done;
		document.body.append(other);
	})`);
	const inOther = `document.querySelector("#other").contentDocument`;
	await until("the other tab shows its data", () =>
		evaluate(
			`${inOther}.querySelector("#entries").textContent.includes("Zone 4 intervals: 4 min")`,
		),
	);
	await evaluate(`for (const [tab, value] of [[${inOther}, 21], [document, 22]]) {
		tab.querySelector("#log-kind").value = "zone2";
		tab.querySelector("#log-value").value = value;
		tab.querySelector("#log-form").requestSubmit();
	}`);
	const both = await stored();
	check(
		both.includes('"value":21') && both.includes('"value":22'),
		"two tabs logging at once lose nothing",
	);
	await until("the other tab shows this one's entry", () =>
		evaluate(
			`${inOther}.querySelector("#entries").textContent.includes("Zone 2: 22 min")`,
		),
	);
	await evaluate(
		`dispatchEvent(new StorageEvent("storage", { key: "simplefit", newValue: ${JSON.stringify(newer)} }))`,
	);
	check(
		(await text("#entries")).includes("Zone 2: 22 min"),
		"late news of an older save hides nothing",
	);

	// Storage is full for a while, but not for the other tab.
	const full = `Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); };`;
	await evaluate(`window.setItem = Storage.prototype.setItem; ${full}`);
	await add("zone2", "31");
	await add("zone2", "32");
	await evaluate(`{
		const tab = ${inOther};
		tab.querySelector("#log-value").value = 30;
		tab.querySelector("#log-form").requestSubmit();
	}`);
	await until("what the other tab saved shows here too", () =>
		evaluate(
			`document.querySelector("#entries").textContent.includes("Zone 2: 30 min")`,
		),
	);
	await evaluate(`document.querySelector("#other").remove()`);
	check(
		!(await hidden("#problem")) &&
			(await text("#problem")).includes("export a backup now") &&
			(await text("#entries")).includes("Zone 2: 31 min") &&
			!(await stored()).includes('"value":31'),
		"says so for as long as it can't save",
	);
	await evaluate("window.confirm = () => true");
	await importFile(join(downloads, backup));
	const refused = await until("the import is answered", async () => {
		const status = await text("#backup-status");
		return status.includes("mport") ? status : "";
	});
	check(
		refused.startsWith("Couldn't import") &&
			(await text("#entries")).includes("Zone 2: 31 min"),
		`an import that can't be saved changes nothing: ${refused}`,
	);
	await evaluate("Storage.prototype.setItem = window.setItem");
	await add("zone2", "33");
	const caughtUp = await stored();
	check(
		(await hidden("#problem")) &&
			[21, 22, 30, 31, 32, 33].every((n) => caughtUp.includes(`"value":${n}`)),
		"and saves all of it once it can, with what the other tab saved meanwhile",
	);

	check(await hidden("#show-all"), "ten entries show without a button");
	await add("zone2", "34");
	const shown = () =>
		evaluate(`document.querySelectorAll("#entries li").length`);
	const recent = await shown();
	await evaluate(`document.querySelector("#show-all").click()`);
	check(
		recent === 10 && (await shown()) === 11,
		"shows the last ten entries, or all of them",
	);

	// The app stays open past midnight.
	const logDay = () => evaluate(`document.querySelector("#log-day").value`);
	const before = await logDay();
	await evaluate(`{
		const Today = Date;
		window.Date = class extends Today {
			constructor(...args) {
				super(...(args.length ? args : [Today.now() + 86_400_000]));
			}
		};
		document.dispatchEvent(new Event("visibilitychange"));
	}`);
	const after = await logDay();
	check(
		Date.parse(after) - Date.parse(before) === 86_400_000,
		`moves on to the new day: ${before} to ${after}`,
	);

	// What is saved can't be read, first with no room to set it aside.
	const damage = () =>
		evaluate(`localStorage.setItem("simplefit", "{damaged")`);
	await damage();
	await evaluate(`document.querySelector("#export").click()`);
	const rescued = await until("a second backup downloads", () => {
		const files = readdirSync(downloads).filter((f) => f.endsWith(".json"));
		return files.find((f) => f !== backup);
	});
	check(
		readFileSync(join(downloads, rescued), "utf8").includes('"value": 34'),
		"exports what the page has when what is stored can't be read",
	);
	await evaluate(
		`${full} Storage.prototype.getItem = Storage.prototype.setItem;`,
	);
	await add("zone2", "36");
	check(
		(await text("#entries")).includes("Zone 2: 34 min") &&
			(await text("#entries")).includes("Zone 2: 36 min"),
		"keeps what the page has when storage is switched off",
	);
	const { identifier } = await send("Page.addScriptToEvaluateOnNewDocument", {
		source: full,
	});
	await launch();
	await send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
	await evaluate(`{
		const frame = document.body.appendChild(document.createElement("iframe"));
		Storage.prototype.setItem = frame.contentWindow.Storage.prototype.setItem;
	}`);
	await add("zone2", "41");
	check(
		!(await hidden("#problem")) && (await stored()) === "{damaged",
		"never writes over data it can't read or set aside",
	);
	await launch();
	await add("zone2", "42");
	check(
		(await stored()).includes('"value":42') &&
			(await evaluate(
				`Object.entries(localStorage).some(([key, value]) => key.startsWith("simplefit-unreadable-") && value === "{damaged")`,
			)),
		"sets unreadable data aside, then starts afresh",
	);

	// A release is withdrawn, so the one before it is published again, then the withdrawn one is after all.
	for (const [folder, order] of [
		[site, `simplefit-next,simplefit-${version}`],
		[nextSite, `simplefit-${version},simplefit-next`],
	] as const) {
		await server.stop(true);
		server = serve(folder, port);
		await launch();
		await until(
			`the caches are in the order of release: ${order}`,
			async () => (await cacheNames()) === order && (await settled()),
			60,
		);
	}
	check(
		true,
		"going back a release, and forward again, keeps the caches in order",
	);

	const strangers = requests.filter(
		(url) => !url.startsWith(page) && !/^(about|blob|data):/.test(url),
	);
	check(!strangers.length, `asks only its own site for files ${strangers}`);
	check(!errors.length, `the page throws no errors ${errors}`);
}

try {
	await run();
} finally {
	chrome.kill();
	server.stop(true);
}
process.exit(0);
