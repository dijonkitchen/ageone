// Fetch a feed straight from its site, or through a CORS proxy the user chose (off by default).

import { type Feed, parseFeed } from "./feed";
import { decodeEntities } from "./xml";

/** The URL to request: the feed itself, or the proxy template with {url} replaced (or the URL appended). */
export function requestUrl(feedUrl: string, proxy: string | null): string {
	if (!proxy) return feedUrl;
	const encoded = encodeURIComponent(feedUrl);
	return proxy.includes("{url}")
		? proxy.replaceAll("{url}", encoded)
		: `${proxy}${encoded}`;
}

export function normalizeFeedUrl(input: string): string {
	const trimmed = input.trim();
	const url = new URL(
		/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`,
	);
	if (url.protocol !== "https:" && url.protocol !== "http:")
		throw new Error("feeds must be http or https URLs");
	return url.href;
}

/** A web page where a feed was expected, with the feed address the page names, if any. */
export class PageError extends Error {
	constructor(readonly feed: string | null) {
		super(
			feed
				? `This is a web page, not a feed. The page says its feed is at ${feed}.`
				: "This is a web page, not a feed. Look on the site for a link called RSS, Atom, or feed, and add that address.",
		);
	}
}

/** The feed a web page names in a <link rel="alternate">, as browsers and other readers find it. */
export function feedInPage(html: string, base: string): string | null {
	for (const [tag] of html.matchAll(/<link\b[^<>]*>/gi)) {
		const attr = (name: string) => {
			const m = new RegExp(
				`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
				"i",
			).exec(tag);
			return decodeEntities(m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim();
		};
		if (
			!/\balternate\b/i.test(attr("rel")) ||
			!/^application\/(rss|atom)\+xml/i.test(attr("type"))
		)
			continue;
		try {
			const url = new URL(attr("href"), base);
			if (/^https?:$/.test(url.protocol) && url.href !== base) return url.href;
		} catch {
			// not an address: try the page's next link
		}
	}
	return null;
}

/** The text after any leading space and comments. A regular expression for this can be made to backtrack for ages. */
function afterComments(text: string): string {
	let rest = text.trimStart();
	while (rest.startsWith("<!--")) {
		const end = rest.indexOf("-->", 4);
		if (end < 0) return "";
		rest = rest.slice(end + 3).trimStart();
	}
	return rest;
}

function httpProblem(status: number): string {
	if (status === 404 || status === 410)
		return `Nothing is at this address any more (HTTP ${status}). Look for the feed's new address on its site.`;
	if (status === 401 || status === 403)
		return `The site refused the request (HTTP ${status}). It may need an account or block feed readers.`;
	if (status === 429)
		return "The site says it was asked too often (HTTP 429). Wait a while, then refresh.";
	if (status >= 500)
		return `The site has a problem of its own (HTTP ${status}). Try again later.`;
	return `The site answered with an error (HTTP ${status}).`;
}

/** Fetch and parse a feed. Every error's message says, for the reader, what went wrong and what to do. */
export async function fetchFeed(
	url: string,
	proxy: string | null,
	fetcher: typeof fetch = fetch,
	securePage = globalThis.location?.protocol === "https:",
): Promise<Feed> {
	// A secure page may not load http addresses, and most sites with an old http feed address also answer on https.
	const upgraded = !proxy && securePage && url.startsWith("http:");
	const direct = upgraded ? url.replace(/^http:/, "https:") : url;
	const init: RequestInit = {
		credentials: "omit",
		referrerPolicy: "no-referrer",
		cache: "no-cache",
		headers: {
			accept:
				"application/atom+xml, application/rss+xml, application/rdf+xml, application/xml, text/xml;q=0.9, */*;q=0.1",
		},
	};
	let response: Response;
	try {
		response = await fetcher(requestUrl(direct, proxy), init);
	} catch {
		if (proxy)
			throw new Error(
				"Your proxy didn't answer, or doesn't allow this page. Check its address in Settings.",
			);
		// Browsers don't say why a request failed. Asking again without wanting to read the answer succeeds
		// when the site is up and only its missing CORS permission stood in the way.
		const answers = await fetcher(direct, { ...init, mode: "no-cors" }).then(
			() => true,
			() => false,
		);
		if (answers)
			throw new Error(
				"The site doesn't let apps in a browser read its feed. Only a proxy can get around that; you can add one in Settings.",
			);
		throw new Error(
			upgraded
				? "This feed's address starts with http, which a secure page can't load, and the site didn't answer on https."
				: "The site didn't answer. Check the address, or try again later.",
		);
	}
	if (!response.ok) throw new Error(httpProblem(response.status));
	const text = await response.text();
	try {
		return parseFeed(text, url);
	} catch (error) {
		if (/^<(!doctype\s+html|html)\b/i.test(afterComments(text)))
			throw new PageError(feedInPage(text, direct));
		if (/^\s*\{/.test(text))
			throw new Error(
				"This is a JSON file. fread reads RSS and Atom feeds; the site may offer one of those too.",
			);
		throw new Error(
			`The site answered, but not with a feed fread can read (${(error as Error).message}).`,
		);
	}
}
