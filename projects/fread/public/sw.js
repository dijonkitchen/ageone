// Offline app shell: the build puts a hash of the files in the cache name, so a new build replaces the cache.
// Feeds are fetched by the page and their articles kept in IndexedDB, so they are read offline from there.
const VERSION = "__VERSION__";
const CACHE = `fread-${VERSION}`;
const SHELL = [
	"./",
	"index.html",
	"app.js",
	"styles.css",
	"manifest.webmanifest",
	"icon.svg",
];

const STAMPED = ["./", "index.html", "app.js", "styles.css"]; // the build writes the version in these

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches
			.open(CACHE)
			// Past the browser's HTTP cache, which could hold the last build's files and pin them under this version.
			.then(async (cache) => {
				await cache.addAll(
					SHELL.map((url) => new Request(url, { cache: "reload" })),
				);
				// A release caught half published still has some old files: fail, and the browser tries again later.
				for (const file of STAMPED)
					if (!(await (await cache.match(file)).text()).includes(VERSION))
						throw new Error(`${file} is not from this version yet`);
			})
			.then(() => self.skipWaiting())
			.catch(async (error) => {
				await caches.delete(CACHE); // its own, as every worker has its own version
				throw error;
			}),
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((k) => k.startsWith("fread-") && k !== CACHE)
						.map((k) => caches.delete(k)),
				),
			)
			.then(() => self.clients.claim()),
	);
});

// A page asks which version it is getting its files from, to tell whether it is an older one itself.
self.addEventListener("message", (event) => {
	if (event.data === "version") event.source.postMessage({ version: VERSION });
});

self.addEventListener("fetch", (event) => {
	const url = new URL(event.request.url);
	// Only the app's own files; feeds and images go straight to the network.
	if (event.request.method !== "GET" || url.origin !== self.location.origin)
		return;
	event.respondWith(
		caches
			.match(event.request, { ignoreSearch: true })
			.then((hit) => hit ?? fetch(event.request)),
	);
});
