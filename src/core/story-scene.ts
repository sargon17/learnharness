/** What a scene the writer made must satisfy before it can be drawn, and the small repairs that need no second try.
 *  The format is described in src/agent/prompts/story-writer.md. */
import type { StoryScene } from "./story.ts";

const ICONS = new Set(
	"user users server database page folder table lock key clock cloud web phone computer chip memory message queue box bin shield code search money gear stop ok warning".split(
		" ",
	),
);
const ACTIONS = ["show", "hide", "focus", "fail", "change", "send"];

const PLOT_ACTIONS = new Set(["show", "hide", "focus"]);
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const ordered = (values: number[]) => values.every((n, i) => i === 0 || n > values[i - 1]!);
const tuple = (point: unknown): point is [number, number] => Array.isArray(point) && point.length === 2 && point.every(finite);

function checkPlot(p: any, piece: (id: string) => void, segment: (id: string, index: number) => void, bad: string[]): void {
	if (/^(all|at0|title[0-9]+)$/.test(p.id)) bad.push("use a plot id other than all, at0 or title followed by digits");
	const domains: [number, number][] = [];
	for (const axis of ["x", "y"]) {
		const { label, ticks } = p[axis] ?? {};
		if (
			typeof label !== "string" ||
			!label.trim() ||
			label.length > 18 ||
			!Array.isArray(ticks) ||
			ticks.length < 2 ||
			ticks.length > 4 ||
			!ticks.every(finite) ||
			!ordered(ticks) ||
			!finite(ticks.at(-1)! - ticks[0]!)
		)
			bad.push(`plot ${p.id}: ${axis} needs a label up to 18 characters and 2 to 4 increasing numeric ticks`);
		else {
			const span = ticks.at(-1)! - ticks[0]!;
			if (
				ticks.some(
					(n, i) =>
						String(n).length > 6 ||
						(i && (n - ticks[i - 1]!) / span < (axis === "y" ? 0.1 : (String(n).length + String(ticks[i - 1]).length) * 0.03)),
				)
			)
				bad.push("use short, well-spaced plot ticks");
			domains.push([ticks[0]!, ticks.at(-1)!]);
		}
	}
	const inDomain = (point: [number, number]) =>
		domains.length !== 2 || domains.every(([min, max], i) => point[i]! >= min && point[i]! <= max);

	if (!Array.isArray(p.lines) || p.lines.length < 1 || p.lines.length > 3) {
		bad.push(`plot ${p.id}: lines must contain 1 to 3 lines`);
	} else {
		for (const line of p.lines) {
			piece(line?.id);
			if (line?.label !== undefined && (typeof line.label !== "string" || line.label.length > 10))
				bad.push(`plot ${p.id}: a line label must be text up to 10 characters`);
			if (line?.dashed !== undefined && typeof line.dashed !== "boolean") bad.push(`plot ${p.id}: dashed must be a boolean`);
			const points = line?.points;
			if (!Array.isArray(points) || points.length < 2 || points.length > 8 || !points.every(tuple) || !ordered(points.map(([x]) => x))) {
				bad.push(`plot ${p.id}: a line needs 2 to 8 points with increasing x coordinates`);
				continue;
			}
			if (!points.every(inDomain)) bad.push(`plot ${p.id}: line points must stay within the axis ticks`);
			for (let i = 0; i < points.length - 1; i++) segment(line.id, i);
		}
	}

	if (p.markers === undefined) return;
	if (!Array.isArray(p.markers) || p.markers.length > 2) {
		bad.push(`plot ${p.id}: markers must contain at most 2 markers`);
		return;
	}
	for (const marker of p.markers) {
		piece(marker?.id);
		if (!tuple(marker?.at) || !inDomain(marker.at)) bad.push(`plot ${p.id}: a marker needs two coordinates within the axis ticks`);
		if (marker?.label !== undefined && (typeof marker.label !== "string" || marker.label.length > 10))
			bad.push(`plot ${p.id}: a marker label must be text up to 10 characters`);
	}
}

/** The marks in a narration: `{name}` in front of a word. */
export const marksOf = (say: string): Set<string> => new Set([...say.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!));
/** Narration as plain text, without marks. */
export const plainSay = (say: string): string => say.replace(/\{\w+\}/g, "");

/** What would break the drawing. Text that is a little too long is fine: the parts shrink to fit.
 *  `stage` is the scene whose parts are on screen; a scene with its own parts replaces it. */
export function problems(scene: StoryScene, stage?: StoryScene, usable?: StoryScene["moves"]): string[] {
	const bad: string[] = [];
	const can = new Set<string>();
	const numbers = new Map<string, number>();
	const arrows = new Set<string>();
	const is = (v: unknown, what: string) => typeof v === "string" || bad.push(what + " must be text");
	const parts = (scene.parts ?? stage?.parts) as any[] | undefined;
	const hasPlot = parts?.some((p) => p?.kind === "plot");
	is(scene.title, "title");
	if (typeof scene.say !== "string" || !plainSay(scene.say).trim()) bad.push("say needs narration");
	const marks = marksOf(String(scene.say));
	if (!parts?.length) bad.push(stage ? "parts can't be empty" : "the first scene needs at least one part");
	if (scene.wait !== undefined && !(scene.wait >= 0)) bad.push("wait must be a number of seconds");
	// Names become ids in the drawing's markup, so nothing but a plain word may pass.
	const add = (name: unknown, target: string) => {
		if (typeof name !== "string" || !/^\w+$/.test(name)) bad.push("an id must be one plain word");
		else if (can.has(target)) bad.push(`the id ${name} is used twice`);
		can.add(target);
	};
	for (const p of parts ?? []) {
		if (!p || typeof p !== "object") {
			bad.push("invalid part");
			continue;
		}
		add(p.id, p.id);
		const piece = (k: string) => add(k, `${p.id}.${k}`);
		try {
			if (p.kind === "plot") {
				if (parts?.length !== 1) bad.push(`plot ${p.id} must be the only part on its stage`);
				checkPlot(p, piece, (id, index) => add(`s${index}`, `${p.id}.${id}.s${index}`), bad);
			} else if (p.kind === "table")
				p.rows.forEach((r: unknown[], i: number) => {
					piece("r" + i);
					if (r.length !== p.columns.length) bad.push(`row ${i} of ${p.id} needs ${p.columns.length} cells`);
					r.forEach((c, j) => {
						piece(`r${i}c${j}`);
						is(c, "a cell");
					});
				});
			else if (p.kind === "code")
				p.lines.forEach((l: unknown, i: number) => {
					piece("l" + i);
					is(l, "a code line");
				});
			else if (p.kind === "steps")
				p.items.forEach((s: unknown, i: number) => {
					piece("i" + i);
					is(s, "a step");
				});
			else if (p.kind === "bars")
				p.items.forEach((b: any, i: number) => {
					piece("i" + i);
					numbers.set(`${p.id}.i${i}`, Infinity);
					is(b.label, "a label");
					if (!(b.value >= 0)) bad.push("a bar needs a number");
				});
			else if (p.kind === "pair")
				for (const side of ["left", "right"]) {
					piece(side);
					is(p[side].title, "a title");
					p[side].points.forEach((s: unknown) => is(s, "a point"));
				}
			else if (p.kind === "flow") {
				const ids = p.nodes.map((n: any) => {
					piece(n.id);
					is(n.text, "a node");
					return n.id;
				});
				for (const l of p.links ?? []) {
					if (!ids.includes(l[0]) || !ids.includes(l[1])) bad.push(`link ${l} goes nowhere`);
					else arrows.add(`${p.id}.${l[0]} ${p.id}.${l[1]}`).add(`${p.id}.${l[1]} ${p.id}.${l[0]}`);
				}
				// A picture we don't have is left out; the name still says what it is.
				for (const n of p.nodes) if (!ICONS.has(n.icon)) delete n.icon;
			} else if (p.kind === "tree")
				p.levels.forEach((l: any) => {
					piece(l.id);
					if (p.levels.length >= 5) bad.push(`${p.id} has too many levels`);
					l.items.forEach((s: unknown) => is(s, "a box"));
					if (l.items[l.on] === undefined) bad.push(`"on" of ${l.id} must be the position of a box`);
				});
			else if (p.kind === "count") {
				is(p.label, "a label");
				numbers.set(p.id, p.of ?? Infinity);
				if (!(p.value >= 0)) bad.push("a count needs a number");
				if (p.of !== undefined && !(p.of >= p.value)) bad.push(`"of" must be at least "value"`);
			} else bad.push(`there is no part called ${p.kind}`);
		} catch {
			bad.push(`part ${p?.id} is not complete`);
		}
	}
	if (scene.hidden !== undefined && hasPlot) {
		if (!scene.parts || !Array.isArray(scene.hidden)) bad.push("plot hidden targets must be listed on a new stage");
		else
			for (const target of scene.hidden) {
				if (!can.has(target)) bad.push(`plot hidden target ${target} does not exist`);
			}
	} else if (scene.parts && scene.hidden) scene.hidden = scene.hidden.filter((target) => can.has(target));
	if (!Array.isArray(scene.moves)) return [...bad, "moves must be a list"];
	for (const m of scene.moves) {
		const before = bad.length;
		if (hasPlot) {
			if (!Array.isArray(m) || m.length !== 3 || !marks.has(m[0]) || !PLOT_ACTIONS.has(m[1]) || !can.has(m[2])) {
				bad.push(`plot move ${m}: use a narration mark, show, hide or focus, and an existing plot target`);
			} else usable?.push(m);
			continue;
		}
		if (
			!Array.isArray(m) ||
			m.length < 3 ||
			m.length > (m[1] === "send" ? 5 : 4) ||
			!m.slice(0, 3).every((v) => typeof v === "string") ||
			m.slice(3).some((v) => typeof v !== "string" && typeof v !== "number")
		) {
			bad.push("move must contain a mark, action and target");
			continue;
		}
		if (!marks.has(m[0])) bad.push(`move ${m}: no word is marked ${m[0]}`);
		if (!ACTIONS.includes(m[1])) bad.push(`move ${m}: there is no action ${m[1]}`);
		if (!can.has(m[2])) bad.push(`move ${m}: there is no target ${m[2]}`);
		if (m[1] === "send" && !arrows.has(`${m[2]} ${m[3]}`)) bad.push(`move ${m}: no arrow joins ${m[2]} and ${m[3]}`);
		const limit = numbers.get(m[2]);
		if (m[1] === "change" && limit !== undefined) {
			if (typeof m[3] !== "number" || !(m[3] >= 0 && m[3] <= limit))
				bad.push(`move ${m}: ${m[2]} needs a number${limit < Infinity ? " up to " + limit : ""}`);
		} else if (m[1] === "change" && (typeof m[3] !== "string" || !/\.(r\d+c\d+|l\d+|i\d+)$|^[^.]+\.(?!left$|right$|r\d+$)\w+$/.test(m[2])))
			bad.push(`move ${m}: change needs one piece of text and its new value`);
		if (bad.length === before) usable?.push(m);
	}
	return bad;
}

/** A move that can't work is left out: the piece it was about is then simply there from the start. */
export function dropBadMoves(scene: StoryScene, stage?: StoryScene): void {
	const usable: StoryScene["moves"] = [];
	const bad = problems(scene, stage, usable);
	if (bad.length && (scene.parts ?? stage?.parts)?.some((p) => p?.kind === "plot")) return;
	scene.moves = usable;
}

/** Small things that need no second try. */
function normalize(scene: StoryScene, stage?: StoryScene): StoryScene {
	// "{key} row" means "{key}row"
	if (typeof scene.say === "string") scene.say = scene.say.replace(/\{(\w+)\}\s+/g, "{$1}");
	if (scene.moves === undefined) scene.moves = [];
	if (scene.parts !== undefined && !Array.isArray(scene.parts)) throw new Error("invalid parts");
	if (scene.wait) scene.wait = Math.min(8, Math.max(3, scene.wait));
	// The same stage again is no new stage: drawing it again would lose everything that happened on it.
	// The names alone don't tell: a new stage often calls its parts "f" and "t" again.
	const orderedKeys = (value: any): unknown => {
		if (Array.isArray(value)) return value.map(orderedKeys);
		if (value && typeof value === "object") {
			return Object.fromEntries(
				Object.keys(value)
					.sort()
					.map((key) => [key, orderedKeys(value[key])]),
			);
		}
		return value;
	};
	const shape = (p: any) =>
		p?.kind === "plot"
			? orderedKeys(p)
			: [
					p.kind,
					p.id,
					p.columns,
					...(p.nodes ?? p.levels ?? []).map((n: any) => n.id + (n.text ?? "")),
					p.rows?.map((r: unknown[]) => r[0]),
					p.lines,
					p.items?.map((i: any) => i.label ?? i),
					p.left?.title,
					p.right?.title,
					p.label,
				];
	const ids = (s: StoryScene) => JSON.stringify((s.parts ?? []).map(shape));
	if (stage && scene.parts?.length === 0) delete scene.parts;
	const plot = (scene.parts ?? stage?.parts)?.some((p) => p?.kind === "plot");
	if (
		stage &&
		scene.parts &&
		ids(scene) === ids(stage) &&
		(!plot ||
			scene.hidden === undefined ||
			(Array.isArray(scene.hidden) && JSON.stringify(scene.hidden) === JSON.stringify(stage.hidden ?? [])))
	) {
		delete scene.parts;
		delete scene.hidden;
	}
	if (!plot) {
		if (!scene.parts) delete scene.hidden;
		else scene.hidden = Array.isArray(scene.hidden) ? scene.hidden : [];
	}
	return scene;
}

export function tidy(scene: StoryScene, stage?: StoryScene): StoryScene {
	normalize(scene, stage);
	if (scene.hidden?.length) problems(scene, stage);
	return scene;
}

/** Parse, tidy and check one line from the writer. Throws with the reasons when it can't be drawn. */
export function checkScene(raw: string, stage?: StoryScene): { scene: StoryScene; bad: string[] } {
	let scene: StoryScene;
	try {
		scene = normalize(JSON.parse(raw) as StoryScene, stage);
	} catch {
		return { scene: {} as StoryScene, bad: ["it is not valid JSON"] };
	}
	const usable: StoryScene["moves"] = [];
	const bad = problems(scene, stage, usable);
	if (usable.length && bad.length && bad.every((b) => b.startsWith("move "))) {
		scene.moves = usable;
		return { scene, bad: [] };
	}
	return { scene, bad };
}
