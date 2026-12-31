import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Chat } from "./types.ts";

interface Gateway {
	readonly keyEnv: string;
	readonly openaiBaseUrl: string;
	readonly routing?: Record<string, unknown>;
	readonly openWeightHosts?: readonly string[];
	/** Gateway-neutral model name to this gateway's name, where they differ. */
	readonly modelIds?: Record<string, string>;
}

export interface ModelsConfig {
	readonly gateway: string;
	readonly roles: Record<string, string>;
	readonly openWeightModels?: readonly string[];
	readonly gateways: Record<string, Gateway>;
}

/** SONAL_MODELS, else the nearest harness/models.json above `start`. */
export const findModelsConfig = (start = process.cwd()): string => {
	if (process.env.SONAL_MODELS) return process.env.SONAL_MODELS;
	for (let dir = start; ; dir = dirname(dir)) {
		const candidate = join(dir, "harness", "models.json");
		if (existsSync(candidate)) return candidate;
		if (dirname(dir) === dir) break;
	}
	throw new Error("harness/models.json not found; set SONAL_MODELS");
};

export const loadConfig = (): ModelsConfig =>
	JSON.parse(readFileSync(findModelsConfig(), "utf8"));

/**
 * The model for a role on the active gateway, with the request fields that carry its privacy and
 * host routing. A model ID never appears in this project's code. Mirrors resolveModel in
 * harness/config.mjs for the two gateways; a `<vendor>:<model>` role is not supported here.
 */
export const modelForRole = (role: string, config: ModelsConfig) => {
	const spec = config.roles[role];
	if (!spec) throw new Error(`no model role "${role}" in harness/models.json`);
	const routed = spec.match(/^([a-z][a-z0-9-]*):(.+)$/);
	const route = routed?.[1] ?? config.gateway;
	const name = routed?.[2] ?? spec;
	const gateway = config.gateways[route];
	if (!gateway)
		throw new Error(
			`role ${role} uses ${spec}; only gateways in harness/models.json work`,
		);
	const openWeight = config.openWeightModels?.includes(name) ?? false;
	const routing = {
		...gateway.routing,
		...(openWeight && gateway.openWeightHosts
			? route === "openrouter"
				? { only: gateway.openWeightHosts, allow_fallbacks: false }
				: { only: gateway.openWeightHosts }
			: {}),
	};
	return {
		model: gateway.modelIds?.[name] ?? name,
		url: `${gateway.openaiBaseUrl}/chat/completions`,
		keyEnv: gateway.keyEnv,
		fields:
			route === "openrouter"
				? { provider: routing }
				: { providerOptions: { gateway: routing } },
	};
};

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export const gatewayChat = (
	role: string,
	config: ModelsConfig = loadConfig(),
	env: Record<string, string | undefined> = process.env,
	fetcher: Fetch = fetch,
): Chat => {
	const target = modelForRole(role, config);
	return async (messages) => {
		const apiKey = env[target.keyEnv];
		if (!apiKey) throw new Error(`${target.keyEnv} is not set`);
		const response = await fetcher(target.url, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${apiKey}`,
				"Content-Type": "application/json",
				"X-Title": "Sonal",
			},
			body: JSON.stringify({
				model: target.model,
				messages,
				temperature: 0,
				...target.fields,
			}),
		});
		if (!response.ok) {
			throw new Error(`gateway ${response.status}: ${await response.text()}`);
		}
		const data = (await response.json()) as {
			choices?: { message?: { content?: string | null } }[];
		};
		return data.choices?.[0]?.message?.content ?? "";
	};
};
