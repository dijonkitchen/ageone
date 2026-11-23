// Chat requests for digest-bot, sent to the model each role names in harness/models.json.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function loadConfig(path = join(ROOT, "harness", "models.json")) {
  return JSON.parse(readFileSync(path, "utf8"));
}

// An OpenAI-compatible chat completion request for a role, with OpenRouter's privacy routing
// and, for open-weight models, the US/EU host allowlist.
export function chatRequest(config, role, messages, env = process.env) {
  const id = config.roles[role];
  if (!id?.startsWith("openrouter/")) throw new Error(`role ${role} is not an OpenRouter model: ${id}`);
  const model = id.slice("openrouter/".length);
  const { routing, openWeightHosts, openWeightModels } = config.openRouter;
  const provider = openWeightModels.includes(model)
    ? { ...routing, only: openWeightHosts, allow_fallbacks: false }
    : { ...routing };
  return {
    url: "https://openrouter.ai/api/v1/chat/completions",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.OPENROUTER_API_KEY ?? ""}` },
    body: { model, messages, provider },
  };
}
