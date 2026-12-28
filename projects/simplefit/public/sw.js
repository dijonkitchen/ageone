// Offline and safe updates. The build names the script and styles after their version, and index.html asks for
// them by those names, so a page never mixes files from two versions, whichever version's worker answers it.
// A new version downloads whole during one launch and takes over from the next; the page already open keeps going.
const VERSION = "__VERSION__";
const CACHE = `simplefit-${VERSION}`;
const FILES = [
	"./",
	"index.html",
	`app.${VERSION}.js`,
	`styles.${VERSION}.css`,
	"manifest.webmanifest",
	"icon.svg",
	"icon-180.png",
	"icon-512.png",
];

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches
			.delete(CACHE) // still there from before a newer version was withdrawn, and out of order below
			.then(() => caches.open(CACHE))
			.then((cache) =>
				cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" }))),
			)
			.then(() => self.skipWaiting())
			.catch(async (error) => {
				// Or its empty cache would count as the version before, and push out the real one.
				await caches.delete(CACHE);
				throw error;
			}),
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys() // oldest first
			.then((keys) =>
				Promise.all(
					keys
						.filter((k) => k.startsWith("simplefit-"))
						// Keep the version before too: a page of it may still be loading.
						.slice(0, -2)
						.map((k) => caches.delete(k)),
				),
			)
			.then(() => self.clients.claim()),
	);
});

self.addEventListener("fetch", (event) => {
	const request = event.request;
	if (
		request.method !== "GET" ||
		new URL(request.url).origin !== self.location.origin
	)
		return;
	event.respondWith(
		caches.open(CACHE).then(async (cache) => {
			const hit =
				request.mode === "navigate"
					? await cache.match("index.html")
					: ((await cache.match(request)) ?? (await caches.match(request)));
			return hit ?? fetch(request);
		}),
	);
});
