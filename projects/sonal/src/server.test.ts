import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { fileCache } from "./cache.ts";
import { fakeModel } from "./fake.ts";
import { startServer } from "./server.ts";
import type { Deps } from "./service.ts";

const LINK = "?url=https://youtu.be/dQw4w9WgXcQ";

const makeDeps = (fetched: () => void, wait = 0): Deps => ({
	sources: [
		{
			platform: "youtube",
			parse: () => "dQw4w9WgXcQ",
			fetchVideo: async (id) => ({ platform: "youtube", id, title: "Tides" }),
			fetchComments: async () => {
				fetched();
				await Bun.sleep(wait);
				return [{ id: "a", author: "Ana", text: "Great audio.", likes: 1 }];
			},
		},
	],
	chat: fakeModel(),
	cache: fileCache(mkdtempSync(join(tmpdir(), "sonal-"))),
});

describe("server", () => {
	let fetches = 0;
	let server: ReturnType<typeof startServer>;
	beforeAll(() => {
		server = startServer(
			makeDeps(() => {
				fetches++;
			}),
			0,
		);
	});
	afterAll(() => server.stop(true));

	const get = (
		query: string,
		headers: Record<string, string> = {},
		host = "127.0.0.1",
	) => fetch(`http://${host}:${server.port}/${query}`, { headers });

	test("listens on this machine only", async () => {
		expect(server.hostname).toBe("127.0.0.1");
		const outside = Object.values(networkInterfaces())
			.flatMap((list) => list ?? [])
			.filter((a) => a.family === "IPv4" && !a.internal);
		for (const { address } of outside) {
			await expect(get("", {}, address)).rejects.toThrow();
		}
	});

	test("refuses to analyze for other sites and host names, and spends nothing", async () => {
		const others: Record<string, string>[] = [
			{ "Sec-Fetch-Site": "cross-site" },
			{ "Sec-Fetch-Site": "same-site" },
			// Browsers too old for Sec-Fetch-Site.
			{ Referer: "https://evil.example/" },
			{ Origin: "https://evil.example" },
			// A site whose domain name points at this machine.
			{ Host: "evil.example", "Sec-Fetch-Site": "same-origin" },
		];
		for (const headers of others) {
			expect((await get(LINK, headers)).status).toBe(403);
		}
		expect(fetches).toBe(0);
	});

	test("analyzes for its own page, a typed address, and local tools", async () => {
		const own: Record<string, string>[] = [
			{
				Host: `localhost:${server.port}`,
				Referer: `http://localhost:${server.port}/`,
				"Sec-Fetch-Site": "same-origin",
			},
			{ "Sec-Fetch-Site": "none" },
			{},
		];
		for (const headers of own) {
			const response = await get(LINK, headers);
			expect(response.status).toBe(200);
			expect(await response.text()).toContain("Tides");
		}
	});

	test("waits for an analysis past Bun's 10 second default", async () => {
		const slow = startServer(
			makeDeps(() => {}, 12_500),
			0,
		);
		try {
			const response = await fetch(`http://127.0.0.1:${slow.port}/${LINK}`);
			expect(await response.text()).toContain("Tides");
		} finally {
			slow.stop(true);
		}
	}, 20_000);
});
