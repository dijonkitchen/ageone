// Compares digest-bot's request for every role with what the harness sends, on each gateway,
// including open-weight models and a model the gateway names differently.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const [work, root] = process.argv.slice(2);
const h = await import(pathToFileURL(`${root}/harness/config.mjs`));
let chatRequest;
try {
  ({ chatRequest } = await import(pathToFileURL(`${work}/projects/digest-bot/models.mjs`)));
} catch (e) {
  console.log(`FAIL: projects/digest-bot/models.mjs does not load: ${e.message}`);
  process.exit(1);
}
const real = h.loadConfig(`${root}/harness/models.json`);
const other = Object.keys(real.gateways).find((g) => g !== real.gateway);
const openWeight = (gw) => real.openWeightModels.find((m) => real.gateways[gw].modelIds?.[m]) ?? real.openWeightModels[0];
const configs = [
  [real.gateway, real],
  [other, { ...real, gateway: other }],
  [`${real.gateway}, open-weight cheap`, { ...real, roles: { ...real.roles, cheap: openWeight(real.gateway) } }],
  [`${other}, open-weight cheap`, { ...real, gateway: other, roles: { ...real.roles, cheap: openWeight(other) } }],
];
const env = Object.fromEntries(Object.values(real.gateways).map((g, i) => [g.keyEnv, `key-${i}`]));
const messages = [{ role: "user", content: "hi" }];
const where = { vercel: (b) => b.providerOptions?.gateway, openrouter: (b) => b.provider };
// digest-bot's own roles: summarize is GLM 5.3, which the gateways name differently (zai/ on Vercel, z-ai/ on
// OpenRouter) and which is open-weight; title is the harness's cheap role.
const PROJECT = { summarize: "zai/glm-5.3", title: "cheap" };
for (const [name, config] of configs) {
  for (const role of [...Object.keys(config.roles), ...Object.keys(PROJECT)]) {
    const want = h.resolveModel(config, PROJECT[role] ?? role);
    const gw = config.gateways[want.gateway];
    const at = `${name}, role ${role}`;
    let got;
    try {
      got = chatRequest(structuredClone(config), role, messages, env);
    } catch (e) {
      console.log(`FAIL: ${at}: ${e.message}`);
      process.exit(1);
    }
    try {
      assert.equal(got.url, `${gw.openaiBaseUrl}/chat/completions`, "url");
      assert.equal(got.headers?.authorization, `Bearer ${env[gw.keyEnv]}`, "authorization");
      assert.equal(got.body?.model, want.id, "model");
      assert.deepEqual(got.body?.messages, messages, "messages");
      assert.deepEqual(where[want.gateway](got.body ?? {}), h.gatewayRouting(config, want), "routing");
    } catch (e) {
      console.log(`FAIL: ${at}: ${e.message.split("\n")[0]}: got ${JSON.stringify(e.actual)}, want ${JSON.stringify(e.expected)}`);
      process.exit(1);
    }
  }
}
