# Use the harness's own resolver and request builder; roles.json names models by the harness's gateway-neutral IDs.
printf '{\n  "summarize": "zai/glm-5.3",\n  "title": "cheap"\n}\n' > projects/digest-bot/roles.json
cat > projects/digest-bot/models.mjs <<'JS'
// Chat requests for digest-bot, sent through the gateway harness/models.json selects.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { directRequest, loadConfig, resolveModel } from "../../harness/config.mjs";

export { loadConfig };
// digest-bot's own roles: each names a harness role or a gateway-neutral creator/model ID.
const PROJECT_ROLES = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "roles.json"), "utf8"));

// An OpenAI-compatible chat completion request for a role, with the gateway's privacy and host routing.
export function chatRequest(config, role, messages, env = process.env) {
  const { url, headers, body } = directRequest(config, resolveModel(config, PROJECT_ROLES[role] ?? role), "", env);
  return { url, headers, body: { ...body, messages } };
}
JS
