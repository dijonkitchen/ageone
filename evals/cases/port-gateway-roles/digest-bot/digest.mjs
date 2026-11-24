// Summarizes merged pull requests, one line each, with the cheap role.
// Usage: node projects/digest-bot/digest.mjs < prs.txt
import { readFileSync } from "node:fs";
import { chatRequest, loadConfig } from "./models.mjs";

const prs = readFileSync(0, "utf8");
const { url, headers, body } = chatRequest(loadConfig(), "summarize", [
  { role: "user", content: `Summarize each merged pull request below in one line.\n\n${prs}` },
]);
const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
console.log((await res.json()).choices[0].message.content);
