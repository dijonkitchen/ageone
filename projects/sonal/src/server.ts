import { errorPage, formPage, resultPage } from "./page.ts";
import { analyzeUrl, type Deps } from "./service.ts";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * Whether a request comes from this server's own page, a typed address, or a local tool
 * (which sends no browser headers), not from another site open in the same browser. The
 * host check stops a site that points its own domain name at this machine, and the Referer
 * check covers browsers too old to send Sec-Fetch-Site.
 */
export const fromOwnPage = (request: Request): boolean => {
	const url = new URL(request.url);
	const site = request.headers.get("sec-fetch-site");
	const from = request.headers.get("referer") ?? request.headers.get("origin");
	return (
		LOCAL_HOSTS.has(url.hostname) &&
		(from === null ||
			from === url.origin ||
			from.startsWith(`${url.origin}/`)) &&
		(site === null || site === "same-origin" || site === "none")
	);
};

/**
 * Serves the page on this machine only, and analyzes a video only when its own page asks,
 * since each analysis spends the operator's YouTube quota and model credit.
 */
export const startServer = (deps: Deps, port: number) =>
	Bun.serve({
		port,
		hostname: "127.0.0.1",
		// An analysis can take longer than Bun's default 10 seconds.
		idleTimeout: 0,
		async fetch(request) {
			const html = (body: string, status = 200) =>
				new Response(body, {
					status,
					headers: { "content-type": "text/html; charset=utf-8" },
				});
			const url = new URL(request.url).searchParams.get("url");
			if (!url) return html(formPage());
			if (!fromOwnPage(request)) {
				return html(errorPage("Paste the link here to analyze it."), 403);
			}
			try {
				return html(resultPage(await analyzeUrl(deps, url)));
			} catch (error) {
				return html(errorPage((error as Error).message), 502);
			}
		},
	});
