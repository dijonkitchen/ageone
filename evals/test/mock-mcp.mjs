// Minimal local MCP server for testing tool discovery without a paid search request.
import { createServer } from "node:http";

export function startMockMcp() {
  const calls = [];
  const server = createServer((req, res) => {
    if (req.method !== "POST") { res.writeHead(405).end(); return; }
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      let request;
      try { request = JSON.parse(body); } catch { res.writeHead(400).end(); return; }
      calls.push(request.method);
      if (request.id === undefined) { res.writeHead(202).end(); return; }
      const result = request.method === "initialize"
        ? { protocolVersion: request.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "mock-kagi", version: "1" } }
        : request.method === "tools/list"
          ? { tools: [{ name: "kagi_search_fetch", description: "Search the web", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } }] }
          : {};
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }));
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, calls, url: `http://127.0.0.1:${server.address().port}/mcp` })));
}
