import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { networkInterfaces } from "node:os";
import { startServer } from "../src/cli/server.js";

describe("local web server (REQ-SERVER)", () => {
	let calls = 0;
	let server: ReturnType<typeof startServer>;
	beforeAll(() => {
		server = startServer(0, () => async () => {
			calls += 1;
			return { content: "ok", tokens: 1, cost: 0 };
		});
	});
	afterAll(() => server.stop(true));

	const post = (headers: Record<string, string> = {}, host = "127.0.0.1") =>
		fetch(`http://${host}:${server.port}/api/chat`, {
			method: "POST",
			headers,
			body: JSON.stringify({ role: "cheap", messages: [] }),
		});

	it("AC-SERVER-1: listens on the loopback address only", async () => {
		expect(server.hostname).toBe("127.0.0.1");
		const outside = Object.values(networkInterfaces())
			.flatMap((list) => list ?? [])
			.filter((a) => a.family === "IPv4" && !a.internal);
		for (const { address } of outside) {
			await expect(post({}, address)).rejects.toThrow();
		}
	});

	it("AC-SERVER-2: answers its own page and local tools", async () => {
		const own = `http://localhost:${server.port}`;
		const page = {
			Host: `localhost:${server.port}`,
			Origin: own,
			"Sec-Fetch-Site": "same-origin",
		};
		for (const headers of [page, {}]) {
			const response = await post(headers);
			expect(response.status).toBe(200);
			expect(await response.json()).toMatchObject({ content: "ok" });
		}
	});

	it("AC-SERVER-2: refuses other sites and host names without a model call", async () => {
		const before = calls;
		const others: Record<string, string>[] = [
			{ Origin: "https://evil.example" },
			{ Origin: "null" },
			{ Origin: "http://localhost:1" },
			{ "Sec-Fetch-Site": "cross-site" },
			{ "Sec-Fetch-Site": "same-site" },
			// A site whose domain name points at this machine.
			{ Host: "evil.example", Origin: "http://evil.example" },
		];
		for (const headers of others) {
			expect((await post(headers)).status).toBe(403);
		}
		expect(calls).toBe(before);
	});
});
