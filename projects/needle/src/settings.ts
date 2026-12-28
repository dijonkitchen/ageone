// The page's settings, saved as one JSON text. A model key belongs to the gateway it was entered for,
// so a build that uses another gateway never sends it there.
import { roleNames } from "./providers";

export type Settings = {
	key: string;
	role: string;
	proxy: string;
	pasted: string;
};

const asRecord = (value: unknown): Record<string, unknown> =>
	typeof value === "object" && value !== null
		? (value as Record<string, unknown>)
		: {};

function parse(text: string | null): Record<string, unknown> {
	try {
		return asRecord(JSON.parse(text ?? ""));
	} catch {
		return {};
	}
}

const string = (value: unknown) => (typeof value === "string" ? value : "");

/** The saved settings for this gateway, with defaults for whatever is missing or no longer valid. */
export function parseSettings(text: string | null, gateway: string): Settings {
	const saved = parse(text);
	const role = string(saved.role);
	return {
		key: string(asRecord(saved.keys)[gateway]),
		role: roleNames().includes(role) ? role : "default",
		proxy: string(saved.proxy),
		pasted: string(saved.pasted),
	};
}

/** The text to save: these settings, and the keys already saved for other gateways. */
export function serializeSettings(
	{ key, ...rest }: Settings,
	text: string | null,
	gateway: string,
): string {
	const keys = { ...asRecord(parse(text).keys), [gateway]: key };
	return JSON.stringify({ ...rest, keys });
}
