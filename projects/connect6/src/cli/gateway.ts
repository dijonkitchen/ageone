/**
 * Model access for the LLM player, outside the pure core: reads the role's
 * model from the repo's harness/models.json and calls the gateway that file
 * sets (Vercel AI Gateway by default, OpenRouter with one setting) with that
 * gateway's privacy settings. Never put a model ID in code.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Chat, ChatMessage } from "../core/index.js";

interface Gateway {
	readonly keyEnv: string;
	readonly openaiBaseUrl: string;
	readonly modelsUrl?: string;
	readonly routing?: Record<string, unknown>;
	readonly openWeightHosts?: readonly string[];
	/** Gateway-neutral model name to this gateway's name, where they differ. */
	readonly modelIds?: Record<string, string>;
}

export interface ModelsConfig {
	readonly gateway?: string;
	readonly roles: Record<string, string>;
	readonly openWeightModels?: readonly string[];
	readonly gateways?: Record<string, Gateway>;
}

/** How each gateway reads its privacy and host settings, as in harness/config.mjs. */
const GATEWAY_FIELDS: Record<
	string,
	(routing: Record<string, unknown>) => Record<string, unknown>
> = {
	openrouter: (routing) => ({ provider: routing, usage: { include: true } }),
	vercel: (routing) => ({ providerOptions: { gateway: routing } }),
};

/** CONNECT6_MODELS, else the nearest harness/models.json above `start`. */
export const findModelsConfig = (start = process.cwd()): string => {
	const fromEnv = process.env.CONNECT6_MODELS;
	if (fromEnv) return fromEnv;
	for (let dir = start; ; dir = dirname(dir)) {
		const candidate = join(dir, "harness", "models.json");
		if (existsSync(candidate)) return candidate;
		if (dirname(dir) === dir) break;
	}
	throw new Error("harness/models.json not found; set CONNECT6_MODELS");
};

export interface RoleModel {
	readonly role: string;
	/** The gateway's own model id. */
	readonly model: string;
	/** The gateway's OpenAI-compatible chat completions URL. */
	readonly url: string;
	/** The environment variable that holds the gateway's key. */
	readonly keyEnv: string;
	/** The gateway's public price list, if it has one. */
	readonly modelsUrl?: string;
	/** Privacy and host routing, in the gateway's own request fields. */
	readonly fields: Record<string, unknown>;
}

export const modelForRole = (
	role: string,
	config: ModelsConfig = JSON.parse(readFileSync(findModelsConfig(), "utf8")),
): RoleModel => {
	const spec = config.roles[role];
	if (!spec) throw new Error(`no model role "${role}" in harness/models.json`);
	const routed = spec.match(/^([a-z][a-z0-9-]*):(.+)$/);
	const route = routed?.[1] ?? config.gateway ?? "";
	const name = routed?.[2] ?? spec;
	const gateway = config.gateways?.[route];
	const toFields = GATEWAY_FIELDS[route];
	if (!gateway || !toFields) {
		throw new Error(
			`role ${role} uses ${spec}; only roles on a gateway (${Object.keys(GATEWAY_FIELDS).join(", ")}) work`,
		);
	}
	// Open-weight models only on the listed US/EU hosts, with no fallback to others.
	const openWeight = config.openWeightModels?.includes(name) ?? false;
	const routing: Record<string, unknown> = { ...gateway.routing };
	if (openWeight && gateway.openWeightHosts) {
		routing.only = gateway.openWeightHosts;
		if (route === "openrouter") routing.allow_fallbacks = false;
	}
	return {
		role,
		model: gateway.modelIds?.[name] ?? name,
		url: `${gateway.openaiBaseUrl}/chat/completions`,
		keyEnv: gateway.keyEnv,
		modelsUrl: gateway.modelsUrl,
		fields: toFields(routing),
	};
};

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export const gatewayChat = (
	target: RoleModel,
	apiKey: string | undefined = process.env[target.keyEnv],
	fetcher: Fetch = fetch,
): Chat => {
	return async (messages: readonly ChatMessage[]) => {
		if (!apiKey) throw new Error(`${target.keyEnv} is not set`);
		const response = await fetcher(target.url, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${apiKey}`,
				"Content-Type": "application/json",
				"X-Title": "Connect6",
			},
			body: JSON.stringify({
				model: target.model,
				messages,
				...target.fields,
			}),
		});
		if (!response.ok) {
			throw new Error(`gateway ${response.status}: ${await response.text()}`);
		}
		const data = (await response.json()) as {
			choices?: { message?: { content?: string | null } }[];
			usage?: { total_tokens?: number; cost?: number; gateway_cost?: number };
		};
		return {
			content: data.choices?.[0]?.message?.content ?? "",
			tokens: data.usage?.total_tokens ?? 0,
			// Vercel bills gateway_cost: the model's cost plus its zero data retention fee.
			cost: data.usage?.gateway_cost ?? data.usage?.cost ?? 0,
		};
	};
};

/** Rough tokens per LLM turn: the board, the prompt, and a short reply. */
export const TOKENS_PER_TURN = 1_200;
/** Rough LLM turns per game (games run about 15 to 40 turns a side). */
export const TURNS_PER_GAME = 30;

/**
 * Estimated USD for `turns` LLM turns, from the gateway's public price list;
 * null when it has none or prices can't be fetched.
 */
export const estimateCost = async (
	target: Pick<RoleModel, "model" | "modelsUrl">,
	turns: number,
	fetcher: Fetch = fetch,
): Promise<number | null> => {
	if (!target.modelsUrl) return null;
	try {
		const response = await fetcher(target.modelsUrl, { method: "GET" });
		// OpenRouter lists prompt and completion prices; Vercel AI Gateway lists input and output.
		const data = (await response.json()) as {
			data?: {
				id: string;
				pricing?: {
					prompt?: string;
					completion?: string;
					input?: string;
					output?: string;
				};
			}[];
		};
		const entry = data.data?.find((m) => m.id === target.model);
		if (!entry?.pricing) return null;
		const prompt = Number(entry.pricing.prompt ?? entry.pricing.input ?? 0);
		const completion = Number(
			entry.pricing.completion ?? entry.pricing.output ?? 0,
		);
		// Assume most tokens are prompt; replies stay short.
		return turns * TOKENS_PER_TURN * (0.85 * prompt + 0.15 * completion);
	} catch {
		return null;
	}
};
