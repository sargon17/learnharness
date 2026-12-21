import { test } from "node:test";
import assert from "node:assert/strict";
import { createStage, type StageHost, type StoryPalette } from "../lib/story-stage.ts";
import { checkScene } from "../src/core/story-scene.ts";
import { parseSay } from "../src/core/story-speech.ts";
import type { StoryScene, StoryMove } from "../src/core/story.ts";
import { traces } from "./fixtures/story-traces.ts";

const palette: StoryPalette = {
	paper: [20, 20, 20],
	ink: [230, 230, 230],
	accent: [255, 212, 94],
	muted: [144, 144, 144],
	error: [255, 0, 0],
};
const check = (scene: StoryScene, stage?: StoryScene) => checkScene(JSON.stringify(scene), stage);

for (const [key, fixtures] of Object.entries(traces)) {
	test(`${key} follows Python line order, holds the prediction and restores state on replay`, () => {
		const active = new Set<string>();
		const elements = new Map<string, ReturnType<StageHost["el"]>>();
		const source: string[] = [];
		const stage = createStage(
			{
				insert: (_, html) => source.push(html),
				el(name) {
					if (!elements.has(name))
						elements.set(name, {
							style: {} as CSSStyleDeclaration,
							firstElementChild: null,
							setAttribute(attr, value) {
								if (attr === "data-active") value === "true" ? active.add(name) : active.delete(name);
							},
						});
					return elements.get(name)!;
				},
			},
			"test-",
		);
		const loop = key === "loop";
		const sequence: number[] = [];
		let chapter: StoryScene | undefined;
		let pause = 0;
		for (const raw of fixtures) {
			const { scene, bad } = check(raw, chapter);
			assert.deepEqual(bad, []);
			if (scene.parts) chapter = scene;
			const words = parseSay(scene.say).map(({ text, mark }, i) => ({ text, mark, start: i / 4, end: (i + 1) / 4 }));
			const start = stage.duration;
			stage.add({ scene, words, length: words.length / 4 + 0.5 + (scene.wait ?? 0) });
			for (const w of words) {
				if (!w.mark) continue;
				stage.render(start + w.start, palette, true);
				assert.equal(active.size, 1);
				const line = Number([...active][0]!.split("~line")[1]) + 1;
				if (line !== sequence.at(-1)) sequence.push(line);
				assert.match(stage.description(start + w.start)!, new RegExp("Executing line " + line));
			}
			if (scene.wait) pause = stage.duration - 1;
		}
		assert.deepEqual(sequence, loop ? [1, 2, 3, 2, 3, 2, 4] : [1, 2, 4]);
		assert.equal(source.filter((html) => html.includes('class="trace-line"')).length, 1);
		const output = () => elements.get("test-s0.~value" + (loop ? 2 : 1))?.textContent;
		for (const t of [pause, stage.duration, 0, pause, stage.duration]) {
			stage.render(t, palette);
			const expected = t === stage.duration ? (loop ? "5" : "7") : "—";
			assert.equal(output(), expected);
			assert.ok(stage.description(t)?.includes("Output: " + expected));
			if (t === pause) assert.ok(stage.description(t)?.includes(loop ? "total: 2. n: 3" : "score: 7"));
			if (t === 0) assert.equal(active.size, 0);
		}
	});
}

test("trace validation rejects broken cues as a unit and leaves ordinary code editable", () => {
	const scene: StoryScene = traces.loop[0]!;
	const code = scene.parts![0]!;
	for (const change of [
		{ trace: ["i", "j", "k", "l"] },
		{ trace: ["x", "x"] },
		{ trace: null },
		{ lines: ["a".repeat(25)] },
		{ id: "all" },
		{ id: undefined },
	]) {
		assert.ok(checkScene(JSON.stringify({ ...scene, parts: [{ ...code, ...change }] })).bad.length);
	}
	for (const move of [
		["zero", "focus", "c.l4"],
		["zero", "change", "c.l1", "x"],
		["zero", "change", "c.v2", "x"],
		["zero", "change", "c.out", 5],
		["zero", "hide", "c"],
		["start", "focus", "c.l1"],
		["missing", "focus", "c.l2"],
	] satisfies StoryMove[]) {
		const moves = [...scene.moves, move];
		const checked = check({ ...scene, moves });
		assert.ok(checked.bad.length);
		assert.deepEqual(checked.scene.moves, moves);
	}
	const plain = {
		...scene,
		parts: [{ kind: "code", id: "c", lines: code.lines }],
		moves: [["start", "change", "c.l0", "total = 1"]] as StoryMove[],
	};
	assert.deepEqual(check(plain, scene).bad, []);
	assert.ok(check(plain, scene).scene.parts);
	assert.ok(check({ ...scene, hidden: ["c.l0"] }).bad.length);
});
