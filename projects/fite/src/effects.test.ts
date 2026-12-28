import { expect, test } from "bun:test";
import { Effects } from "./effects";

test("sparks and shake last a set number of steps, however often they are drawn", () => {
	const effects = new Effects();
	effects.step([
		{ type: "hit", x: 100, y: 30 },
		{ type: "whoosh", x: 0, y: 0 },
	]);
	expect(effects.sparks).toHaveLength(1);
	expect(effects.shake).toBe(4);
	let steps = 1;
	for (; effects.sparks.length; steps++) effects.step([]);
	expect(steps).toBe(10);
	expect(effects.shake).toBe(0);
	effects.step([{ type: "ko", x: 100, y: 30 }]);
	expect(effects.shake).toBe(10);
});
