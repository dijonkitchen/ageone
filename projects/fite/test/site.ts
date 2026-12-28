// Test the built game in Chrome at the path GitHub Pages serves it from: a whole tournament, from the title to the
// ending, won once with each of the keyboard, the on-screen touch controls, and a gamepad. CI runs it before publishing.
// Usage: bun run test:site [<site folder holding fite/> | <address of the published game>]
// CHROME names the browser (default google-chrome).
import { existsSync, mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BOSS } from "../src/fighters";

const PREFIX = "/ageone/";
const target = process.argv[2] ?? "_site";
const live = /^https?:/.test(target);

function check(ok: unknown, what: string): void {
	if (!ok) throw new Error(`failed: ${what}`);
	console.log(`ok: ${what}`);
}

const site = resolve(target);
const server = Bun.serve({
	port: 0,
	fetch(request) {
		const path = decodeURIComponent(new URL(request.url).pathname);
		if (!path.startsWith(PREFIX) || path.includes(".."))
			return new Response("not found", { status: 404 });
		let file = join(site, path.slice(PREFIX.length));
		if (existsSync(file) && statSync(file).isDirectory())
			file = join(file, "index.html");
		return existsSync(file)
			? new Response(Bun.file(file))
			: new Response("not found", { status: 404 });
	},
});
const page = live ? target : `http://localhost:${server.port}${PREFIX}fite/`;

// Chrome, driven over the DevTools protocol so the test adds no dependency.
const profile = mkdtempSync(join(tmpdir(), "fite-chrome-"));
const chrome = Bun.spawn(
	[
		process.env.CHROME ?? "google-chrome",
		"--headless=new",
		"--no-first-run",
		"--remote-debugging-port=0",
		`--user-data-dir=${profile}`,
		"about:blank",
	],
	{ stdout: "ignore", stderr: Bun.file(join(profile, "stderr.txt")) },
);

async function until<T>(
	what: string,
	probe: () => T | Promise<T>,
	seconds = 15,
): Promise<NonNullable<T>> {
	for (let i = 0; i < seconds * 10; i++) {
		const value = await probe();
		if (value) return value as NonNullable<T>;
		await Bun.sleep(100);
	}
	throw new Error(`timed out: ${what}`);
}

// The page's clock, moved only by the test, so a tournament takes seconds and plays the same way every time.
// Events, controls, simulation, and drawing are the game's own.
const CLOCK = `{
	let now = 0;
	let next = null;
	performance.now = () => now;
	Date.now = () => 1;
	window.requestAnimationFrame = (callback) => { next = callback; return 1; };
	window.frames60 = (count) => {
		for (let i = 0; i < count; i++) {
			now += 1000 / 60;
			const callback = next;
			next = null;
			callback(now);
		}
		const { screen, opponent } = document.querySelector("canvas").dataset;
		return { screen, opponent };
	};
}`;

// Chrome has no way to plug in a gamepad for a test, so the page is given one with the standard layout.
const GAMEPAD = `{
	const pad = { axes: [0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false })) };
	window.pad = pad;
	navigator.getGamepads = () => [pad];
}`;

type Button = "up" | "down" | "left" | "right" | "punch" | "kick";
type Seen = { screen: string; opponent: string };

async function run(): Promise<void> {
	const portFile = join(profile, "DevToolsActivePort");
	// A busy CI machine can take far longer than 15 seconds to start Chrome for the first time.
	const port = await until(
		"Chrome starts",
		() => {
			if (chrome.exitCode !== null)
				throw new Error(
					`Chrome stopped: ${readFileSync(join(profile, "stderr.txt"), "utf8")}`,
				);
			return (
				existsSync(portFile) && readFileSync(portFile, "utf8").split("\n")[0]
			);
		},
		60,
	);
	const tab = await until("Chrome opens a tab", async () => {
		const response = await fetch(`http://127.0.0.1:${port}/json/list`);
		const tabs = (await response.json()) as {
			type: string;
			webSocketDebuggerUrl: string;
		}[];
		return tabs.find((t) => t.type === "page");
	});
	const socket = new WebSocket(tab.webSocketDebuggerUrl);
	await new Promise((done, fail) => {
		socket.onopen = done;
		socket.onerror = fail;
	});

	type Reply = {
		id?: number;
		method?: string;
		// biome-ignore lint/suspicious/noExplicitAny: protocol messages are untyped here
		params?: any;
		// biome-ignore lint/suspicious/noExplicitAny: protocol messages are untyped here
		result?: any;
		error?: { message: string };
	};
	const requests: string[] = [];
	const errors: string[] = [];
	const waiting = new Map<number, (message: Reply) => void>();
	socket.onmessage = (event) => {
		const message = JSON.parse(String(event.data)) as Reply;
		if (message.id) {
			const answer = waiting.get(message.id);
			waiting.delete(message.id);
			if (typeof answer === "function") answer(message);
		} else if (message.method === "Network.requestWillBeSent")
			requests.push(message.params.request.url);
		else if (message.method === "Runtime.exceptionThrown")
			errors.push(JSON.stringify(message.params.exceptionDetails));
		else if (
			message.method === "Log.entryAdded" &&
			message.params.entry.level === "error"
		)
			errors.push(`${message.params.entry.text} ${message.params.entry.url}`);
	};
	let id = 0;
	const send = async (method: string, params: object = {}) => {
		const reply = await new Promise<Reply>((done) => {
			waiting.set(++id, done);
			socket.send(JSON.stringify({ id, method, params }));
		});
		if (reply.error) throw new Error(`${method}: ${reply.error.message}`);
		return reply.result;
	};
	const evaluate = async (expression: string) => {
		const { result, exceptionDetails } = await send("Runtime.evaluate", {
			expression,
			returnByValue: true,
		});
		if (exceptionDetails)
			throw new Error(`${expression}: ${JSON.stringify(exceptionDetails)}`);
		return result.value;
	};
	const open = async () => {
		await evaluate("window.beforeLoad = true");
		await send("Page.navigate", { url: page });
		await until("the title shows", () =>
			evaluate(
				`!window.beforeLoad && document.readyState === "complete" &&
				(window.frames60?.(1), document.querySelector("canvas")?.dataset.screen === "title")`,
			).catch(() => false),
		);
	};
	const KEYS: Record<Button | "start" | "punch2", string> = {
		start: "Enter",
		punch2: "KeyK",
		up: "KeyW",
		down: "KeyS",
		left: "KeyA",
		right: "KeyD",
		punch: "KeyF",
		kick: "KeyG",
	};
	const key = (button: keyof typeof KEYS, down: boolean) =>
		send("Input.dispatchKeyEvent", {
			type: down ? "keyDown" : "keyUp",
			code: KEYS[button],
			key: KEYS[button].slice(3).toLowerCase(),
		});

	for (const domain of ["Page", "Network", "Runtime", "Log"])
		await send(`${domain}.enable`);

	// First as a visitor gets it, running on the browser's own clock.
	await open();
	await key("punch", true);
	await until("a key press starts the game", () =>
		evaluate(`document.querySelector("canvas").dataset.screen === "select"`),
	);
	await key("punch", false);
	check(true, "it loads at its published path, and a key press starts it");

	const frames = (count: number): Promise<Seen> =>
		evaluate(`frames60(${count})`);
	const said = () =>
		evaluate(`document.querySelector("[role=status]").textContent`);

	/** Play from the title to the ending on easy, moving forward and kicking, continuing after any loss. */
	const tournament = async (
		control: string,
		press: (button: Button, down: boolean) => Promise<unknown>,
	) => {
		const tap = async (button: Button) => {
			await press(button, true);
			await frames(4);
			await press(button, false);
			return frames(4);
		};
		for (const button of ["down", "down", "left", "down", "punch"] as const)
			await tap(button);
		let seen = await tap("right");
		check(seen.screen === "select", `${control}: picks easy and a tournament`);
		seen = await tap("punch");
		check(seen.screen === "vs", `${control}: picks a fighter`);
		const met: string[] = [];
		let forward = false;
		for (let i = 0; i < 2000 && seen.screen !== "champion"; i++) {
			if (seen.opponent !== met.at(-1)) met.push(seen.opponent);
			const fighting = seen.screen === "fight";
			if (fighting !== forward) {
				await press("right", fighting);
				forward = fighting;
			}
			const button = fighting ? "kick" : "punch";
			await press(button, true);
			await frames(10);
			await press(button, false);
			seen = await frames(10);
		}
		check(
			seen.screen === "champion" &&
				met.length === 4 &&
				new Set(met).size === 4 &&
				met.at(-1) === BOSS.id,
			`${control}: wins a whole tournament against ${met.join(", ")}`,
		);
	};

	await send("Page.addScriptToEvaluateOnNewDocument", { source: CLOCK });
	await open();
	const type = async (button: keyof typeof KEYS) => {
		await key(button, true);
		await frames(4);
		await key(button, false);
		return frames(4);
	};
	check(
		(await said()) === "Shell Shock. 1P tournament, 1 of 3.",
		"says what the title shows, for screen readers",
	);
	for (const button of ["down", "punch", "punch", "punch2", "punch"] as const)
		await type(button);
	const versus = await type("start");
	const paused = await said();
	await type("kick");
	await type("up");
	await type("punch");
	await frames(60);
	check(
		versus.screen === "fight" &&
			paused.startsWith("Paused") &&
			(await said()).startsWith("Choose your fighter") &&
			!errors.length,
		`quits a 2P fight, then starts a tournament ${errors}`,
	);

	await open();
	await tournament("keyboard", key);

	// A phone held sideways, played with two thumbs on the on-screen controls.
	await send("Emulation.setDeviceMetricsOverride", {
		width: 844,
		height: 390,
		deviceScaleFactor: 3,
		mobile: true,
	});
	await send("Emulation.setTouchEmulationEnabled", {
		enabled: true,
		maxTouchPoints: 5,
	});
	await open();
	type Point = { x: number; y: number; id: number };
	const held = new Map<Button, Point>();
	// touchStart lists every finger that is down; touchEnd only the ones being lifted.
	const touch = (type: "touchStart" | "touchEnd", touchPoints: Point[]) =>
		send("Input.dispatchTouchEvent", { type, touchPoints });
	check(
		await evaluate(`{
			window.AudioContext = class extends AudioContext {
				constructor() { super(); window.sound = true; }
			};
			document.body.click();
			window.sound;
		}`),
		"a click with no pointer, as assistive technology sends, starts sound",
	);
	await touch("touchStart", [{ x: 422, y: 20, id: 0 }]);
	await touch("touchEnd", []);
	const spots = (await evaluate(`(() => {
		const middle = (e) => {
			const { left, top, width, height } = e.getBoundingClientRect();
			return { x: left + width / 2, y: top + height / 2, reach: width * 0.35 };
		};
		const { reach, ...stick } = middle(document.querySelector(".stick"));
		const [punch, kick] = ["Punch", "Kick"].map((name) =>
			middle(document.querySelector(\`button[aria-label="\${name}"]\`)));
		return {
			up: { x: stick.x, y: stick.y - reach },
			down: { x: stick.x, y: stick.y + reach },
			left: { x: stick.x - reach, y: stick.y },
			right: { x: stick.x + reach, y: stick.y },
			punch,
			kick,
		};
	})()`)) as Record<Button, { x: number; y: number }>;
	check(
		Object.values(spots).every(
			({ x, y }) => x > 0 && x < 844 && y > 0 && y < 390,
		),
		"touch: the first touch shows the controls, all on the screen",
	);
	// START stays under the health bars, which end 23 of the picture's 180 rows down, whatever the screen's shape.
	const clearance: number[] = [];
	for (const width of [844, 693, 520]) {
		await send("Emulation.setDeviceMetricsOverride", {
			width,
			height: 390,
			deviceScaleFactor: 3,
			mobile: true,
		});
		clearance.push(
			await evaluate(`(() => {
				const box = (e) => document.querySelector(e).getBoundingClientRect();
				const [start, screen] = [box(".start"), box("canvas")];
				const bars = screen.top + (screen.height * 23) / 180;
				return start.left >= screen.right || start.bottom <= screen.top ? 0 : start.top - bars;
			})()`),
		);
	}
	check(
		clearance.every((pixels) => pixels >= 0),
		"touch: START covers no health bar on wide, 16:9, or 4:3 screens",
	);
	await send("Emulation.setDeviceMetricsOverride", {
		width: 844,
		height: 390,
		deviceScaleFactor: 3,
		mobile: true,
	});
	const click = async (name: string) => {
		await evaluate(
			`document.querySelector('button[aria-label="${name}"]').click()`,
		);
		return frames(4);
	};
	check(
		(await click("Punch")).screen === "select" &&
			(await click("Kick")).screen === "title",
		"touch: assistive technology can press the buttons",
	);
	await click("Punch");
	await evaluate(`document.querySelector('button[aria-label="Kick"]').focus()`);
	for (const down of ["keyDown", "keyUp"])
		await send("Input.dispatchKeyEvent", {
			type: down,
			code: "Space",
			key: " ",
			text: down === "keyDown" ? " " : "",
			windowsVirtualKeyCode: 32,
		});
	check(
		(await frames(4)).screen === "title",
		"touch: Space presses the button in focus, not punch",
	);
	await evaluate("document.activeElement.blur()");
	await tournament("touch", (button, down) => {
		const thumb = button === "punch" || button === "kick" ? 1 : 0;
		const point = { ...spots[button], id: thumb };
		if (down) held.set(button, point);
		else held.delete(button);
		return down
			? touch("touchStart", [...held.values()])
			: touch("touchEnd", [point]);
	});
	await send("Emulation.setTouchEmulationEnabled", { enabled: false });
	await send("Emulation.clearDeviceMetricsOverride");

	await send("Page.addScriptToEvaluateOnNewDocument", { source: GAMEPAD });
	await open();
	const PAD = { up: 12, down: 13, left: 14, right: 15, punch: 0, kick: 1 };
	await tournament("gamepad", (button, down) =>
		evaluate(`pad.buttons[${PAD[button]}].pressed = ${down}`),
	);

	const strangers = requests.filter(
		(url) => !url.startsWith(page) && url !== "about:blank",
	);
	check(!strangers.length, `asks only its own site for files ${strangers}`);
	check(!errors.length, `the console shows no errors ${errors}`);
}

try {
	await run();
} finally {
	chrome.kill();
	server.stop(true);
}
process.exit(0);
