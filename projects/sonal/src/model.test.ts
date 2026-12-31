import { describe, expect, test } from "bun:test";
import {
	findModelsConfig,
	gatewayChat,
	loadConfig,
	modelForRole,
} from "./model.ts";

const config = {
	gateway: "vercel",
	roles: {
		cheap: "openai/small",
		open: "deepseek/open",
		routed: "openrouter:vendor/other",
		bad: "ollama:x",
	},
	openWeightModels: ["deepseek/open"],
	gateways: {
		vercel: {
			keyEnv: "AI_GATEWAY_API_KEY",
			openaiBaseUrl: "https://gw.test/v1",
			routing: { zeroDataRetention: true },
			openWeightHosts: ["fireworks"],
		},
		openrouter: {
			keyEnv: "OPENROUTER_API_KEY",
			openaiBaseUrl: "https://or.test/v1",
			routing: { zdr: true },
			openWeightHosts: ["deepinfra"],
			modelIds: { "vendor/other": "v/other" },
		},
	},
};

describe("modelForRole", () => {
	test("uses the active gateway's URL, key, and privacy routing", () => {
		expect(modelForRole("cheap", config)).toEqual({
			model: "openai/small",
			url: "https://gw.test/v1/chat/completions",
			keyEnv: "AI_GATEWAY_API_KEY",
			fields: { providerOptions: { gateway: { zeroDataRetention: true } } },
		});
	});
	test("pins open-weight models to the host allowlist", () => {
		expect(modelForRole("open", config).fields).toEqual({
			providerOptions: {
				gateway: { zeroDataRetention: true, only: ["fireworks"] },
			},
		});
	});
	test("a gateway:model role goes through that gateway", () => {
		expect(modelForRole("routed", config)).toMatchObject({
			model: "v/other",
			keyEnv: "OPENROUTER_API_KEY",
			fields: { provider: { zdr: true } },
		});
	});
	test("rejects unknown roles and unknown gateways", () => {
		expect(() => modelForRole("nope", config)).toThrow("no model role");
		expect(() => modelForRole("bad", config)).toThrow("only gateways");
	});
	test("resolves every role in the repo's real roles file", () => {
		expect(findModelsConfig()).toMatch(/harness\/models\.json$/);
		const real = loadConfig();
		for (const role of Object.keys(real.roles)) {
			expect(modelForRole(role, real).model).toBeString();
		}
	});
});

describe("gatewayChat", () => {
	test("sends the role's model with routing and returns the text", async () => {
		let sent: Record<string, unknown> = {};
		let auth = "";
		const chat = gatewayChat(
			"cheap",
			config,
			{ AI_GATEWAY_API_KEY: "KEY" },
			async (_url, init) => {
				sent = JSON.parse(String(init.body));
				auth = String((init.headers as Record<string, string>).Authorization);
				return new Response(
					JSON.stringify({ choices: [{ message: { content: "hi" } }] }),
				);
			},
		);
		expect(await chat([{ role: "user", content: "x" }])).toBe("hi");
		expect(auth).toBe("Bearer KEY");
		expect(sent).toMatchObject({
			model: "openai/small",
			providerOptions: { gateway: { zeroDataRetention: true } },
		});
	});
	test("needs the gateway's key", async () => {
		await expect(gatewayChat("cheap", config, {})([])).rejects.toThrow(
			"AI_GATEWAY_API_KEY",
		);
	});
});
