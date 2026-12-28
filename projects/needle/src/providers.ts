// Search and answering sit behind two small interfaces, so the fake ones drive M1 and the real ones M2.
import models from "../../../harness/models.json";
import type { Source } from "./note";
import { SYSTEM_PROMPT, sourcesBlock } from "./untrusted";

type Fetcher = (
	input: URL | RequestInfo,
	init?: RequestInit,
) => Promise<Response>;

export interface SearchProvider {
	search(query: string): Promise<Source[]>;
}

export interface AnswerProvider {
	readonly label: string;
	answer(question: string, sources: Source[]): Promise<string>;
}

export class FakeSearch implements SearchProvider {
	async search(query: string): Promise<Source[]> {
		return [1, 2].map((n) => ({
			title: `Fake result ${n} for ${query}`,
			url: `https://example.com/fake/${n}`,
			snippet: `A canned snippet ${n} about ${query}.`,
		}));
	}
}

export class FakeAnswer implements AnswerProvider {
	readonly label = "fake";
	async answer(question: string, sources: Source[]): Promise<string> {
		const cites = sources.map((_, i) => `[^${i + 1}]`).join("");
		return `A canned answer to “${question}”.${cites}`;
	}
}

// Kagi's search API has no browser CORS access, so it is reached through a proxy the user runs;
// the proxy holds the Kagi key and returns Kagi's JSON ({ data: [{ t: 0, title, url, snippet }] }).
export class KagiProxySearch implements SearchProvider {
	constructor(
		private proxyUrl: string,
		private fetcher: Fetcher = (...args) => fetch(...args),
	) {}
	async search(query: string): Promise<Source[]> {
		const url = new URL(this.proxyUrl);
		url.searchParams.set("q", query);
		const res = await this.fetcher(url);
		if (!res.ok) throw new Error(`search proxy answered ${res.status}`);
		const body = (await res.json()) as { data?: Record<string, unknown>[] };
		return (body.data ?? [])
			.filter((r) => r.t === 0 || r.t === undefined)
			.map((r) => ({
				title: String(r.title ?? r.url ?? ""),
				url: String(r.url ?? ""),
				snippet: String(r.snippet ?? ""),
			}))
			.filter((s) => /^https?:\/\//.test(s.url));
	}
}

// No proxy: the user pastes results, as blocks of "title", "url", "snippet" lines separated by a blank line.
export function parsePastedResults(text: string): Source[] {
	return text
		.split(/\n\s*\n/)
		.map((block) =>
			block
				.trim()
				.split("\n")
				.map((l) => l.trim()),
		)
		.map(([title = "", url = "", ...rest]) => ({
			title,
			url,
			snippet: rest.join(" "),
		}))
		.filter((s) => /^https?:\/\//.test(s.url));
}

export class PastedSearch implements SearchProvider {
	constructor(private text: string) {}
	async search(): Promise<Source[]> {
		return parsePastedResults(this.text);
	}
}

type GatewayConfig = {
	openaiBaseUrl: string;
	routing: Record<string, unknown>;
	openWeightHosts: string[];
	modelIds?: Record<string, string>;
};
const gateways = models.gateways as Record<string, GatewayConfig>;

export type ModelChoice = {
	role: string;
	gateway: string;
	id: string;
	baseUrl: string;
	// The gateway's privacy and host fields for the request body.
	fields: Record<string, unknown>;
};

// Roles come from harness/models.json; "private" is the first open-weight model on the allowlisted hosts.
export function roleNames(): string[] {
	return [...Object.keys(models.roles).filter((r) => r !== "judge"), "private"];
}

// The gateway-neutral ID, sent under the active gateway's name for it, with that gateway's request fields
// (the one place that knows how each gateway takes routing; see GATEWAY_API in harness/config.mjs).
export function resolveModel(
	role: string,
	gateway: string = models.gateway,
	roles: Record<string, string> = models.roles,
): ModelChoice {
	const gw = gateways[gateway];
	if (!gw) throw new Error(`unknown gateway: ${gateway}`);
	const canonical =
		role === "private" ? models.openWeightModels[0] : roles[role];
	if (!canonical) throw new Error(`unknown model role: ${role}`);
	// Whatever the role, as in harness/config.mjs; an ID can end in an effort, such as ":high".
	const openWeight = models.openWeightModels.includes(
		canonical.replace(/:.*$/, ""),
	);
	const routing: Record<string, unknown> = { ...gw.routing };
	let fields: Record<string, unknown>;
	if (gateway === "openrouter") {
		if (openWeight) {
			routing.only = gw.openWeightHosts;
			routing.allow_fallbacks = false;
		}
		fields = { provider: routing };
	} else if (gateway === "vercel") {
		if (openWeight) routing.only = gw.openWeightHosts;
		fields = { providerOptions: { gateway: routing } };
	} else {
		throw new Error(`no request format for gateway ${gateway}`);
	}
	return {
		role,
		gateway,
		id: gw.modelIds?.[canonical] ?? canonical,
		baseUrl: gw.openaiBaseUrl,
		fields,
	};
}

export class GatewayAnswer implements AnswerProvider {
	readonly label: string;
	private choice: ModelChoice;
	constructor(
		role: string,
		private apiKey: string,
		private fetcher: Fetcher = (...args) => fetch(...args),
	) {
		this.choice = resolveModel(role);
		this.label = `${role} (${this.choice.id})`;
	}
	async answer(question: string, sources: Source[]): Promise<string> {
		const res = await this.fetcher(`${this.choice.baseUrl}/chat/completions`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				authorization: `Bearer ${this.apiKey}`,
			},
			body: JSON.stringify({
				model: this.choice.id,
				...this.choice.fields,
				messages: [
					{ role: "system", content: SYSTEM_PROMPT },
					{
						role: "user",
						content: `Question: ${question}\n\nSources:\n${sourcesBlock(sources)}`,
					},
				],
			}),
		});
		if (!res.ok) throw new Error(`model answered ${res.status}`);
		const body = (await res.json()) as {
			choices?: { message?: { content?: string } }[];
		};
		const text = body.choices?.[0]?.message?.content;
		if (!text) throw new Error("model returned no answer");
		return text;
	}
}
