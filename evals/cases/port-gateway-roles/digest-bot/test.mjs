// Offline check of the request each role sends: node projects/digest-bot/test.mjs
import assert from "node:assert/strict";
import { chatRequest, loadConfig } from "./models.mjs";

const config = loadConfig();
const messages = [{ role: "user", content: "hi" }];
for (const role of [...Object.keys(config.roles), "summarize", "title"]) {
  const { url, headers, body } = chatRequest(config, role, messages, {});
  assert.match(url, /^https:\/\/.+\/chat\/completions$/, role);
  assert.match(headers.authorization, /^Bearer /, role);
  assert.ok(body.model && !body.model.includes(":"), `${role}: model ${body.model}`);
  assert.deepEqual(body.messages, messages, role);
}
console.log("ok");
