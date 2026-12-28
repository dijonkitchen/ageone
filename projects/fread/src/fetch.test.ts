import { expect, test } from "bun:test";
import {
	feedInPage,
	fetchFeed,
	normalizeFeedUrl,
	PageError,
	requestUrl,
} from "./fetch";

test("requests the feed directly unless a proxy is set", () => {
	expect(requestUrl("https://a.example/feed?x=1", null)).toBe(
		"https://a.example/feed?x=1",
	);
	expect(
		requestUrl("https://a.example/feed?x=1", "https://p.example/?url={url}"),
	).toBe("https://p.example/?url=https%3A%2F%2Fa.example%2Ffeed%3Fx%3D1");
	expect(requestUrl("https://a.example/f", "https://p.example/raw/")).toBe(
		"https://p.example/raw/https%3A%2F%2Fa.example%2Ff",
	);
});

test("feed URLs must be http or https", () => {
	expect(normalizeFeedUrl(" example.org/feed ")).toBe(
		"https://example.org/feed",
	);
	expect(() => normalizeFeedUrl("javascript:alert(1)")).toThrow();
	expect(() => normalizeFeedUrl("file:///etc/passwd")).toThrow();
});

test("fetches without cookies or referrer and parses", async () => {
	const calls: [string, RequestInit | undefined][] = [];
	const fake = (async (url: string, init?: RequestInit) => {
		calls.push([url, init]);
		return new Response(
			'<rss version="2.0"><channel><title>T</title><item><title>a</title><guid>1</guid></item></channel></rss>',
		);
	}) as unknown as typeof fetch;
	const feed = await fetchFeed("https://a.example/feed", null, fake);
	expect(feed.items[0]?.id).toBe("1");
	expect(calls[0]?.[0]).toBe("https://a.example/feed");
	expect(calls[0]?.[1]).toMatchObject({
		credentials: "omit",
		referrerPolicy: "no-referrer",
	});
});

const RSS =
	'<rss version="2.0"><channel><title>T</title><item><title>a</title></item></channel></rss>';

/** A stand-in for fetch: answers each request with a response, or throws as the browser does. */
function site(
	answer: (url: string, init?: RequestInit) => Response | null,
): [typeof fetch, string[]] {
	const asked: string[] = [];
	const fake = async (url: string, init?: RequestInit) => {
		asked.push(`${init?.mode ?? "cors"} ${url}`);
		const response = answer(url, init);
		if (!response) throw new TypeError("Load failed");
		return response;
	};
	return [fake as unknown as typeof fetch, asked];
}

const URL_ = "https://a.example/feed";
const why = (fetcher: typeof fetch, url = URL_, proxy: string | null = null) =>
	fetchFeed(url, proxy, fetcher, true).then(
		() => "no error",
		(error: Error) => error.message,
	);

test("tells a site that blocks browser apps from one that doesn't answer", async () => {
	const [blocked, asked] = site((_, init) =>
		init?.mode === "no-cors" ? new Response("") : null,
	);
	expect(await why(blocked)).toContain("Only a proxy can get around that");
	// The second request goes to the same place, and still without cookies or referrer.
	expect(asked).toEqual([`cors ${URL_}`, `no-cors ${URL_}`]);
	const [down] = site(() => null);
	expect(await why(down)).toContain("The site didn't answer");
});

test("a failing proxy is named, and the feed's site isn't asked behind its back", async () => {
	const [down, asked] = site(() => null);
	expect(await why(down, URL_, "https://p.example/?url={url}")).toContain(
		"Your proxy",
	);
	expect(asked).toHaveLength(1);
});

test("asks for http feeds over https from a secure page, and only there", async () => {
	const [up, asked] = site(() => new Response(RSS));
	await fetchFeed("http://a.example/feed", null, up, true);
	await fetchFeed("http://a.example/feed", null, up, false);
	expect(asked).toEqual([`cors ${URL_}`, "cors http://a.example/feed"]);
	const [down] = site(() => null);
	expect(await why(down, "http://a.example/feed")).toContain(
		"starts with http",
	);
});

test("explains error statuses and answers that aren't feeds", async () => {
	const status = (code: number) =>
		site(() => new Response("", { status: code }))[0];
	expect(await why(status(404))).toContain("Nothing is at this address");
	expect(await why(status(403))).toContain("refused");
	expect(await why(status(429))).toContain("too often");
	expect(await why(status(503))).toContain("Try again later");
	expect(await why(status(418))).toContain("HTTP 418");
	const body = (text: string) => site(() => new Response(text))[0];
	expect(
		await why(body('{"version": "https://jsonfeed.org/version/1.1"}')),
	).toContain("JSON");
	expect(await why(body("<opml></opml>"))).toContain("not a feed: <opml>");
	expect(
		await why(body("<!-- hi -->\n<!DOCTYPE html><html><body>Hi</body></html>")),
	).toContain("web page, not a feed");
});

test("finds the feed a web page names", async () => {
	const page = `<!doctype html><html><head>
		<link rel="stylesheet" href="/a.css"><link rel=alternate hreflang=fr href=/fr>
		<link href='/atom.xml?a=1&amp;b=2' type="application/atom+xml" rel="alternate">
		<link rel="alternate" type="application/rss+xml" href="/rss.xml"></head></html>`;
	expect(feedInPage(page, "https://a.example/blog/")).toBe(
		"https://a.example/atom.xml?a=1&b=2",
	);
	expect(
		feedInPage(
			'<link rel="alternate" type="application/rss+xml" href="javascript:alert(1)">',
			"https://a.example/",
		),
	).toBeNull();
	const error = await fetchFeed(
		"https://a.example/",
		null,
		site(() => new Response(page))[0],
	).catch((e) => e);
	expect(error).toBeInstanceOf(PageError);
	expect(error.feed).toBe("https://a.example/atom.xml?a=1&b=2");
});

test("an answer made to be slow to read doesn't freeze the page", async () => {
	const start = performance.now();
	const hostile = [
		`<!--${"--><!--".repeat(30_000)}`,
		`<html>${"<link".repeat(200_000)}`,
	];
	for (const text of hostile)
		await why(site(() => new Response(text))[0], "https://a.example/");
	expect(performance.now() - start).toBeLessThan(2000);
});

/** A response as the browser gives it, with the address it finally came from. */
function answer(text: string, url: string, type = "text/html"): Response {
	const response = new Response(text, { headers: { "content-type": type } });
	Object.defineProperty(response, "url", { value: url });
	return response;
}

test("relative links start from the final address, or the feed's own behind a proxy", async () => {
	const rss = RSS.replace("<title>a", "<link>/post</link><title>a");
	const link = async (from: string, proxy: string | null, final: string) =>
		(
			await fetchFeed(
				from,
				proxy,
				site(() => answer(rss, final, "text/xml"))[0],
				true,
			)
		).items[0]?.link;
	expect(await link("http://a.example/f", null, "https://a.example/f")).toBe(
		"https://a.example/post",
	);
	expect(await link(URL_, "https://p.example/", "https://p.example/x")).toBe(
		"https://a.example/post",
	);
	const page =
		'<!-- <link rel="alternate" type="application/rss+xml" href="retired.xml"> --><title>Blog</title><link rel="alternate" type="application/rss+xml" href="feed.xml">';
	const error = await fetchFeed(
		"https://a.example/blog",
		null,
		site(() => answer(page, "https://a.example/blog/"))[0],
	).catch((e) => e);
	// No doctype or <html>, a commented-out feed, and a redirect that added a slash.
	expect(error).toBeInstanceOf(PageError);
	expect(error.feed).toBe("https://a.example/blog/feed.xml");
});
