// bun run src/cli.ts <video-url>          prints the analysis as JSON
// bun run src/cli.ts --serve [port]       serves the page at http://localhost:<port>
import { join } from "node:path";
import { fileCache } from "./cache.ts";
import { gatewayChat } from "./model.ts";
import { startServer } from "./server.ts";
import { analyzeUrl } from "./service.ts";
import { youtubeSource } from "./youtube.ts";

// Classification defaults to the cheap role.
const role = process.env.SONAL_ROLE ?? "cheap";
const deps = () => ({
	sources: [youtubeSource()],
	chat: gatewayChat(role),
	cache: fileCache(process.env.SONAL_CACHE ?? join(process.cwd(), ".cache")),
});

const [first, second] = process.argv.slice(2);
if (first === "--serve") {
	const server = startServer(deps(), Number(second ?? 3000));
	console.log(`Sonal at http://localhost:${server.port}`);
} else if (first) {
	console.log(JSON.stringify(await analyzeUrl(deps(), first), null, 2));
} else {
	console.error("usage: cli.ts <video-url> | --serve [port]");
	process.exit(2);
}
