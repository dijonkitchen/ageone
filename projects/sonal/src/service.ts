import { analyze } from "./analyze.ts";
import type { fileCache } from "./cache.ts";
import type { Analysis, Chat, CommentSource } from "./types.ts";

export const COMMENT_LIMIT = 200;

export interface Deps {
	readonly sources: readonly CommentSource[];
	readonly chat: Chat;
	readonly cache: ReturnType<typeof fileCache>;
}

/** Analyses under way, so a second tab or a refresh waits for the first instead of paying again. */
const underWay = new WeakMap<Deps, Map<string, Promise<Analysis>>>();

/** The analysis for a pasted URL: cached per video, else fetched and classified once. */
export const analyzeUrl = async (
	deps: Deps,
	url: string,
	limit = COMMENT_LIMIT,
): Promise<Analysis> => {
	for (const source of deps.sources) {
		const id = source.parse(url);
		if (!id) continue;
		const cached = deps.cache.get(source.platform, id);
		if (cached) return cached;
		const running = underWay.get(deps) ?? new Map<string, Promise<Analysis>>();
		underWay.set(deps, running);
		const key = `${source.platform}:${id}`;
		const started = running.get(key);
		if (started) return started;
		const run = (async () => {
			const [video, comments] = await Promise.all([
				source.fetchVideo(id),
				source.fetchComments(id, limit),
			]);
			const analysis = await analyze(deps.chat, video, comments);
			deps.cache.set(analysis);
			return analysis;
		})();
		running.set(key, run);
		try {
			return await run;
		} finally {
			running.delete(key);
		}
	}
	throw new Error("not a supported video URL");
};
