// The page: renders the data, saves every change to localStorage, and exports and imports backups.
// All text goes in with textContent.

import { backupDue, heart, nextAction, trends, vo2max, week } from "./advice";
import { dayOf } from "./dates";
import { ZONES, type Zone, zoneRange } from "./formulas";
import {
	addEntry,
	type Data,
	emptyData,
	exported,
	KIND_INFO,
	KINDS,
	type Kind,
	LIMITS,
	parse,
	removeEntry,
	serialize,
	setProfile,
	setTargets,
} from "./store";

const KEY = "simplefit";
const $ = <T extends HTMLElement>(id: string) =>
	document.getElementById(id) as T;

type Edit = (data: Data) => Data;
// Edits that couldn't be saved, to make again on whatever is stored by the time a save works.
let pending: Edit[] = [];
// Why the last change isn't saved on this device; shown until a save works.
let problem = "";
// Nothing but an import the person agreed to writes over data that can't be read.
const UNREADABLE =
	"The data saved here can't be read, so nothing new can be added. Open SimpleFit again, or import a backup to replace it.";

/** The saved record, as text: null if there is none, undefined if the browser won't say. */
function saved(): string | null | undefined {
	try {
		return localStorage.getItem(KEY);
	} catch {
		return undefined;
	}
}

function launch(): Data {
	const raw = saved();
	if (!raw) return emptyData();
	try {
		return parse(raw);
	} catch {}
	// Never lose data we couldn't read: move it aside, and only then start afresh.
	try {
		localStorage.setItem(`${KEY}-unreadable-${Date.now()}`, raw);
		localStorage.removeItem(KEY);
		problem =
			"The data saved here couldn't be read. It was set aside, and you're starting afresh: import a backup if you have one.";
	} catch {
		problem = UNREADABLE; // no room to set it aside
	}
	return emptyData();
}

let data = launch();
const today = () => dayOf(new Date());
let shownDay = today();
let showAll = false;
const RECENT = 10;

/** What is saved now, by any tab, with this one's pending edits made. Throws if it can't be read. */
function current(): Data {
	const raw = saved();
	if (raw === undefined) return data;
	return pending.reduce(
		(data, edit) => edit(data),
		raw ? parse(raw) : emptyData(),
	);
}

/** Keep the data on this device; false if it can't be. */
function save(next: Data): boolean {
	try {
		localStorage.setItem(KEY, serialize(next));
	} catch {
		return false;
	}
	pending = [];
	problem = "";
	return true;
}

/** Make a change; false if it can't be made because what is saved can't be read. */
function change(edit: Edit): boolean {
	let now: Data;
	try {
		now = current();
	} catch {
		problem = UNREADABLE;
		render();
		return false;
	}
	data = edit(now);
	pending.push(edit);
	if (!save(data))
		problem =
			"Couldn't save on this device: export a backup now, or this is gone when you close the app.";
	render();
	return true;
}

function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	text = "",
	className = "",
): HTMLElementTagNameMap[K] {
	const e = document.createElement(tag);
	if (text) e.textContent = text;
	if (className) e.className = className;
	return e;
}

function metric(
	label: string,
	value: string,
	bar?: [number, number],
): HTMLElement {
	const row = el("div", "", "metric");
	row.append(el("span", label));
	if (bar) {
		const p = el("progress");
		p.ariaLabel = label;
		p.max = Math.max(1, bar[1]);
		p.value = Math.min(bar[0], p.max);
		row.append(p);
	} else row.append(el("span"));
	row.append(el("strong", value));
	return row;
}

function sparkline(points: number[]): SVGSVGElement {
	const ns = "http://www.w3.org/2000/svg";
	const svg = document.createElementNS(ns, "svg");
	svg.setAttribute("viewBox", "0 0 100 28");
	svg.setAttribute("preserveAspectRatio", "none");
	svg.setAttribute("aria-hidden", "true");
	const real = points.filter((p) => !Number.isNaN(p));
	if (real.length) {
		const lo = Math.min(...real);
		const hi = Math.max(...real);
		const xy = points
			.map((p, i) =>
				Number.isNaN(p)
					? null
					: `${(i / Math.max(1, points.length - 1)) * 100},${24 - ((p - lo) / (hi - lo || 1)) * 20}`,
			)
			.filter(Boolean)
			.join(" ");
		const line = document.createElementNS(ns, "polyline");
		line.setAttribute("points", xy);
		line.setAttribute("fill", "none");
		line.setAttribute("stroke", "currentColor");
		line.setAttribute("stroke-width", "2");
		line.setAttribute("vector-effect", "non-scaling-stroke");
		svg.append(line);
	}
	return svg;
}

function render(): void {
	const day = today();
	const h = heart(data, day);
	const v = vo2max(data, day);
	const done = week(data, day);

	$("problem").hidden = !problem;
	if ($("problem").textContent !== problem) $("problem").textContent = problem;

	const due = backupDue(data, new Date());
	const reminder = $("backup-reminder");
	reminder.hidden = !due;
	reminder.textContent = data.lastExport
		? "It has been over 30 days since your last backup. Export one below."
		: "You haven't backed up yet. Export a copy below.";

	$("next").textContent = nextAction(data, day).text;

	const weekEl = $("week");
	weekEl.replaceChildren(
		metric("Zone 2", `${done.zone2} / ${data.targets.zone2} min`, [
			done.zone2,
			data.targets.zone2,
		]),
		metric("Zone 4", `${done.zone4} / ${data.targets.zone4} min`, [
			done.zone4,
			data.targets.zone4,
		]),
		metric("Strength", `${done.strength} / ${data.targets.strength}`, [
			done.strength,
			data.targets.strength,
		]),
		metric("Resting HR", h.rest === null ? "not logged" : `${h.rest} bpm`),
		metric(
			"VO₂max",
			v === null
				? "needs resting HR and age"
				: `${v.value} ${v.measured ? "measured" : "estimated"}${v.band ? `, ${v.band}` : ""}`,
		),
	);

	const select = $<HTMLSelectElement>("log-kind");
	if (!select.options.length)
		for (const kind of KINDS) {
			const o = el(
				"option",
				`${KIND_INFO[kind].label} (${KIND_INFO[kind].unit})`,
			);
			o.value = kind;
			select.append(o);
		}
	const dayInput = $<HTMLInputElement>("log-day");
	dayInput.max = day;
	// Past midnight, a date nobody changed moves on to today.
	if (!dayInput.value || dayInput.value === shownDay) dayInput.value = day;
	shownDay = day;

	const list = $("entries");
	list.replaceChildren(
		...data.entries
			.slice(showAll ? 0 : -RECENT)
			.reverse()
			.map((e) => {
				const li = el("li");
				li.append(
					el(
						"span",
						`${e.day}  ${KIND_INFO[e.kind].label}: ${e.value} ${e.value === 1 ? KIND_INFO[e.kind].unit.replace(/s$/, "") : KIND_INFO[e.kind].unit}`,
					),
				);
				const del = el("button", "Delete");
				del.type = "button";
				del.setAttribute(
					"aria-label",
					`Delete ${KIND_INFO[e.kind].label} on ${e.day}`,
				);
				del.addEventListener("click", () =>
					change((d) => removeEntry(d, e.id)),
				);
				li.append(del);
				return li;
			}),
	);

	const more = $("show-all");
	more.hidden = data.entries.length <= RECENT;
	more.textContent = showAll
		? `Show the last ${RECENT}`
		: `Show all ${data.entries.length}`;

	$("trends").replaceChildren(
		...trends(data, day).map((t) => {
			const row = el("div", "", "metric");
			row.append(
				el("span", KIND_INFO[t.kind].label),
				sparkline(t.points),
				el("span", t.direction, t.direction),
			);
			return row;
		}),
	);

	const zones = $("zones");
	if (h.max === null || h.rest === null || h.mismatch)
		zones.replaceChildren(
			el(
				"p",
				h.mismatch
					? `Your resting heart rate (${h.rest} bpm) should be well below your max (${h.max} bpm). Check both to see your zones.`
					: "Add your birth year (or measured max heart rate) and log a resting heart rate to see your zones.",
			),
		);
	else {
		const table = el("table");
		const head = el("tr");
		head.append(el("th", "Zone"), el("th", "Heart rate"), el("th", "Reserve"));
		table.append(head);
		for (const z of Object.keys(ZONES).map(Number) as Zone[]) {
			const [lo, hi] = zoneRange(z, h.rest, h.max);
			const [a, b] = ZONES[z];
			const tr = el("tr");
			tr.append(
				el("td", String(z)),
				el("td", `${lo}-${hi} bpm`),
				el("td", `${a * 100}-${b * 100}%`),
			);
			table.append(tr);
		}
		zones.replaceChildren(
			el(
				"p",
				`Max ${h.max} bpm (${h.measuredMax ? "measured" : "estimated from age"}), resting ${h.rest} bpm.`,
			),
			table,
		);
	}

	const form = $<HTMLFormElement>("settings");
	const set = (name: string, value: number | string | null) => {
		const input = form.elements.namedItem(name) as
			| HTMLInputElement
			| HTMLSelectElement;
		if (document.activeElement !== input)
			input.value = value === null ? "" : String(value);
	};
	set("birthYear", data.profile.birthYear);
	set("sex", data.profile.sex);
	set("maxHr", data.profile.maxHr);
	set("zone2", data.targets.zone2);
	set("zone4", data.targets.zone4);
	set("strength", data.targets.strength);

	$("backup-status").textContent = data.lastExport
		? `Last export: ${new Date(data.lastExport).toLocaleDateString()}.`
		: "Never exported.";
}

$<HTMLFormElement>("log-form").addEventListener("submit", (event) => {
	event.preventDefault();
	const kind = $<HTMLSelectElement>("log-kind").value as Kind;
	const value = Number($<HTMLInputElement>("log-value").value);
	const day = $<HTMLInputElement>("log-day").value;
	try {
		const entry = { id: crypto.randomUUID(), day, kind, value };
		const logged = change((d) => addEntry(d, entry));
		$("log-error").textContent = "";
		if (logged) $<HTMLInputElement>("log-value").value = "";
	} catch (e) {
		$("log-error").textContent = (e as Error).message;
	}
});

$<HTMLFormElement>("settings").addEventListener("change", (event) => {
	const input = event.target as HTMLInputElement;
	if (!input.reportValidity()) return;
	const n = input.value === "" ? null : Number(input.value);
	if (input.name === "sex")
		change((d) =>
			setProfile(d, {
				sex: (input.value || null) as Data["profile"]["sex"],
			}),
		);
	else if (input.name === "birthYear" || input.name === "maxHr")
		change((d) => setProfile(d, { [input.name]: n }));
	else if (n !== null) change((d) => setTargets(d, { [input.name]: n }));
});

$("export").addEventListener("click", () => {
	const at = new Date().toISOString();
	// Even if that can't be noted, what the page has is worth a copy.
	if (
		!change((d) => exported(d, at)) &&
		serialize(data) === serialize(emptyData())
	)
		return;
	const blob = new Blob([JSON.stringify(data, null, 2)], {
		type: "application/json",
	});
	const a = el("a");
	a.href = URL.createObjectURL(blob);
	a.download = `simplefit-${today()}.json`;
	a.click();
	setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
});

$("import-button").addEventListener("click", () => $("import").click());

$<HTMLInputElement>("import").addEventListener("change", async (event) => {
	const input = event.target as HTMLInputElement;
	const file = input.files?.[0];
	input.value = "";
	if (!file) return;
	try {
		const imported = parse(await file.text());
		const n = imported.entries.length;
		const now = saved();
		const empty = now === null || now === serialize(emptyData());
		if (
			(pending.length || !empty) &&
			!confirm(
				`Replace everything saved here, including your profile and targets, with this backup of ${n} entries?`,
			)
		)
			return;
		if (!save(imported)) throw new Error("it can't be saved on this device");
		data = imported;
		render();
		$("backup-status").textContent = `Imported ${n} entries.`;
	} catch (e) {
		$("backup-status").textContent =
			`Couldn't import: ${(e as Error).message}.`;
	}
});

$("show-all").addEventListener("click", () => {
	showAll = !showAll;
	render();
});

// What another tab saves shows here too.
window.addEventListener("storage", (event) => {
	if (event.key !== KEY && event.key !== null) return;
	try {
		data = current(); // not event.newValue, which this tab may have added to since
		render();
	} catch {} // the next change here says so
});

// An app left open overnight moves on to the new day.
const newDay = () => {
	if (today() !== shownDay) render();
};
document.addEventListener("visibilitychange", newDay);
setInterval(newDay, 60_000);

for (const [name, [min, max]] of Object.entries(LIMITS)) {
	const input = $<HTMLFormElement>("settings").elements.namedItem(
		name,
	) as HTMLInputElement;
	input.min = String(min);
	input.max = String(max);
}

render();
// Offline use, and new versions from the launch after the one that downloads them (see public/sw.js).
navigator.serviceWorker?.register("sw.js").catch(() => {});
navigator.storage?.persist?.().catch(() => {});
