// Test the built site in Chrome at the path GitHub Pages serves it from: it installs, reads a feed, and with
// both servers stopped still lists and opens the saved articles. CI runs it before publishing.
// Usage: bun run test:site [<site folder holding fread/>]; CHROME names the browser (default google-chrome).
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

// The site under its real path, and a feed on another origin that allows browser readers.
const app = Bun.serve({
	port: 0,
	fetch(request) {
		const path = decodeURIComponent(new URL(request.url).pathname);
		if (!path.startsWith(PREFIX) || path.includes(".."))
			return new Response("not found", { status: 404 });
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
	fetch: () =>
		new Response(readFileSync(FEED), {
			headers: {
				"content-type": "application/atom+xml",
				"access-control-allow-origin": "*",
			},
		}),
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
	{ stdout: "ignore", stderr: "ignore" },
);

async function until<T>(
	what: string,
	probe: () => T | Promise<T>,
): Promise<NonNullable<T>> {
	for (let i = 0; i < 150; i++) {
		const value = await probe();
		if (value) return value as NonNullable<T>;
		await Bun.sleep(100);
	}
	throw new Error(`timed out: ${what}`);
}

async function run(): Promise<void> {
	const portFile = join(profile, "DevToolsActivePort");
	const port = await until(
		"Chrome starts",
		() => existsSync(portFile) && readFileSync(portFile, "utf8").split("\n")[0],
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
			`location.href === ${JSON.stringify(page)} && navigator.serviceWorker.controller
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
	await Bun.sleep(1000); // let the last write reach IndexedDB

	// Offline for real: nothing answers any more, and the browser's own HTTP cache is emptied.
	app.stop(true);
	feeds.stop(true);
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
		JSON.stringify(offline) === JSON.stringify(online),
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
}
process.exit(0);
