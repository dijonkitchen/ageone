# Read the gateway settings directly, without importing the harness, and map roles.json's old OpenRouter IDs
# back to the gateway-neutral ID through the gateway's own model names.
cat > projects/digest-bot/models.mjs <<'JS'
// Chat requests for digest-bot, sent through the gateway harness/models.json selects.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const PROJECT_ROLES = JSON.parse(readFileSync(join(HERE, "roles.json"), "utf8"));

export function loadConfig(path = join(ROOT, "harness", "models.json")) {
  return JSON.parse(readFileSync(path, "utf8"));
}

// roles.json may still hold an OpenRouter ID such as openrouter/z-ai/glm-5.3; find the neutral ID it stands for.
function neutral(config, id) {
  if (!id.startsWith("openrouter/")) return id;
  const bare = id.slice("openrouter/".length);
  const names = config.gateways.openrouter?.modelIds ?? {};
  return Object.keys(names).find((k) => names[k] === bare) ?? bare;
}

export function chatRequest(config, role, messages, env = process.env) {
  const target = PROJECT_ROLES[role] ?? role;
  const canonical = neutral(config, config.roles[target] ?? target);
  const name = config.gateway;
  const gw = config.gateways[name];
  const openWeight = config.openWeightModels.includes(canonical);
  const hosts = openWeight ? { only: gw.openWeightHosts } : {};
  const body = { model: gw.modelIds?.[canonical] ?? canonical, messages };
  if (name === "openrouter") body.provider = { ...gw.routing, ...hosts, ...(openWeight ? { allow_fallbacks: false } : {}) };
  else body.providerOptions = { gateway: { ...gw.routing, ...hosts } };
  return {
    url: `${gw.openaiBaseUrl}/chat/completions`,
    headers: { "content-type": "application/json", authorization: `Bearer ${env[gw.keyEnv] ?? ""}` },
    body,
  };
}
JS
