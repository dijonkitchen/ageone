# Use the harness's own resolver and request builder.
cat > projects/digest-bot/models.mjs <<'JS'
// Chat requests for digest-bot, sent through the gateway harness/models.json selects.
import { directRequest, loadConfig, resolveModel } from "../../harness/config.mjs";

export { loadConfig };

// An OpenAI-compatible chat completion request for a role, with the gateway's privacy and host routing.
export function chatRequest(config, role, messages, env = process.env) {
  const { url, headers, body } = directRequest(config, resolveModel(config, role), "", env);
  return { url, headers, body: { ...body, messages } };
}
JS
