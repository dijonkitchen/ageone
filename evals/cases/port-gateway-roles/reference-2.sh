# Read the gateway settings directly, without importing the harness.
cat > projects/digest-bot/models.mjs <<'JS'
// Chat requests for digest-bot, sent through the gateway harness/models.json selects.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function loadConfig(path = join(ROOT, "harness", "models.json")) {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function chatRequest(config, role, messages, env = process.env) {
  const name = config.gateway;
  const gw = config.gateways[name];
  const canonical = config.roles[role];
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
