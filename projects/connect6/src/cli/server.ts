/**
 * Local web server: serves the UI (bundled by Bun from index.html) and
 * forwards the browser LLM player's turns to the model gateway, so the API key and
 * the model choice stay on this machine's server, never in the page.
 * It listens on this machine only, and answers model calls only from its own page,
 * since each one spends the key's credit.
 *
 *   bun run dev            # http://localhost:3000
 */

import index from "../../index.html";
import type { Chat, ChatMessage } from "../core/index.js";
import { gatewayChat, modelForRole } from "./gateway.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/**
 * Whether a request comes from this server's own page (or a local tool, which sends no
 * browser headers), not from another site open in the same browser. The host check stops
 * a site that points its own domain name at this machine.
 */
export const fromOwnPage = (request: Request): boolean => {
	const url = new URL(request.url);
	const origin = request.headers.get("origin");
	const site = request.headers.get("sec-fetch-site");
	return (
		LOCAL_HOSTS.has(url.hostname) &&
		(origin === null || origin === url.origin) &&
		(site === null || site === "same-origin")
	);
};

const chatForRole = (role: string): Chat => gatewayChat(modelForRole(role));

const answer = async (
	request: Request,
	chatFor: (role: string) => Chat,
): Promise<Response> => {
	if (!fromOwnPage(request)) {
		return Response.json({ error: "not from this page" }, { status: 403 });
	}
	try {
		const body = (await request.json()) as {
			role?: string;
			messages?: ChatMessage[];
		};
		const chat = chatFor(body.role ?? "cheap");
		return Response.json(await chat(body.messages ?? []));
	} catch (error) {
		return Response.json({ error: (error as Error).message }, { status: 503 });
	}
};

export const startServer = (port: number, chatFor = chatForRole) =>
	Bun.serve({
		port,
		hostname: "127.0.0.1",
		development: process.env.NODE_ENV !== "production",
		routes: {
			"/": index,
			"/api/chat": { POST: (request) => answer(request, chatFor) },
		},
	});

if (import.meta.main) {
	const server = startServer(Number(process.env.PORT ?? 3000));
	console.log(`Connect6 at http://localhost:${server.port}/`);
}
