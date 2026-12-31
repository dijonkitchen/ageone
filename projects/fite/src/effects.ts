// Hit sparks and screen shake. They age one step per simulation frame, so they last as long on a 30 Hz screen as on
// a 120 Hz one, and drawing only reads them.

import type { SimEvent } from "./sim";

const SPARK_FRAMES = 10;

export interface Spark {
	x: number;
	y: number; // height above the floor
	t: number; // frames since the hit, from 1
	blocked: boolean;
}

export class Effects {
	sparks: Spark[] = [];
	shake = 0; // pixels

	/** Advance one frame, adding what this frame's events show. */
	step(events: readonly SimEvent[]): void {
		this.sparks = this.sparks.filter((s) => ++s.t < SPARK_FRAMES);
		if (this.shake > 0) this.shake--;
		for (const { type, x, y } of events) {
			if (type === "hit" || type === "ko" || type === "block")
				this.sparks.push({ x, y, t: 1, blocked: type === "block" });
			if (type === "hit" || type === "ko") this.shake = type === "ko" ? 10 : 4;
		}
	}
}
