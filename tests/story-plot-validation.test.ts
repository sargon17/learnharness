import assert from "node:assert/strict";
import { test } from "node:test";
import type { StoryScene } from "../src/core/story.ts";
import { checkScene } from "../src/core/story-scene.ts";

const plot = () => ({
	id: "p",
	kind: "plot",
	x: { label: "Load", ticks: [-1, 0, 10] },
	y: { label: "Delay", ticks: [0, 20] },
	lines: [
		{
			id: "rise",
			label: "Measured",
			dashed: true,
			points: [
				[-1, 0],
				[5, 15],
				[10, 10],
			],
		},
	],
	markers: [{ id: "limit", label: "Limit", at: [3, 10] }],
});
const scene = (options: Partial<StoryScene> = {}): StoryScene => ({
	title: "Delay",
	say: "Delay {m}rises with load.",
	moves: [],
	parts: [plot()],
	...options,
});
const check = (s: StoryScene, stage?: StoryScene) => checkScene(JSON.stringify(s), stage);

test("plot cues target the whole plot, lines, segments and markers", () => {
	const stage = check(scene({ hidden: ["p", "p.rise", "p.rise.s0", "p.limit"] }));
	assert.deepEqual(stage.bad, []);
	const result = check(
		scene({
			parts: undefined,
			moves: [
				["m", "show", "p"],
				["m", "hide", "p.rise"],
				["m", "focus", "p.rise.s1"],
				["m", "show", "p.limit"],
			],
		}),
		stage.scene,
	);
	assert.deepEqual(result.bad, []);
	assert.equal(result.scene.moves.length, 4);
});

test("plot rejects malformed geometry, invalid point order and out-of-domain coordinates", () => {
	const p = plot();
	const invalid = [
		{ id: "all" },
		{ id: "at0" },
		{ x: { label: "Load", ticks: [-1, 0, 0.001, 10] } },
		{ x: { label: "Extremely long axis label", ticks: [-1, 10] } },
		{ id: "title1" },
		{ x: { label: "Load", ticks: [-1e308, 1e308] } },
		{ x: { label: "Load", ticks: [0, 0] } },
		{ x: { label: "Load", ticks: [0, "10"] } },
		{ y: { label: "", ticks: [0, 20] } },
		{ lines: [] },
		{
			lines: [
				{
					id: "rise",
					points: [
						[-1, 0],
						[-1, 10],
					],
				},
			],
		},
		{
			lines: [
				{
					id: "rise",
					points: [
						[-1, 0],
						[5, "10"],
					],
				},
			],
		},
		{
			lines: [
				{
					id: "rise",
					points: [
						[-1, 0],
						[5, 21],
					],
				},
			],
		},
		{
			lines: [
				{
					id: "rise",
					points: [
						[-1, 0],
						[5, 20],
					],
					dashed: "yes",
				},
			],
		},
		{ markers: [{ id: "rise", at: [0, 3] }] },
		{ markers: [{ id: "limit", at: [11, 3] }] },
		{ markers: [{ id: "limit", at: [10, 3, 5] }] },
	];
	for (const change of invalid) assert.ok(check(scene({ parts: [{ ...p, ...change }] })).bad.length, JSON.stringify(change));
	assert.ok(check(scene({ parts: [p, { id: "c", kind: "count", label: "Total", value: 1 }] })).bad.length);
});

test("invalid plot cues keep the scene in the repair path", () => {
	for (const move of [
		["m", "fail", "p.rise"],
		["m", "change", "p.rise", "wrong"],
		["m", "focus", "p.rise.s2"],
		["m", "show", "unknown"],
		["m", "hide", "p", "extra"],
		["missing", "focus", "p.rise"],
	] satisfies StoryScene["moves"]) {
		const moves: StoryScene["moves"] = [["m", "focus", "p.rise"], move];
		const result = check(scene({ moves }));
		assert.ok(result.bad.length, JSON.stringify(move));
		assert.deepEqual(result.scene.moves, moves);
	}
	const hidden = ["p.limit", "p.missing"];
	const result = check(scene({ hidden }));
	assert.ok(result.bad.length);
	assert.deepEqual(result.scene.hidden, hidden);
	assert.ok(check(scene({ parts: [], hidden }), check(scene()).scene).bad.length);
});

test("plot dedup keeps identical geometry in play and allows changes to geometry or initial visibility", () => {
	const stage = check(scene({ hidden: ["p.limit"] })).scene;
	const { lines, id, kind, x, y, markers } = plot();
	assert.equal(check(scene({ parts: [{ lines, id, kind, x, y, markers }] }), stage).scene.parts, undefined);
	const changed = [
		{ x: { ...x, label: "Work" } },
		{ y: { ...y, ticks: [0, 30] } },
		{ lines: [{ ...lines[0], dashed: false }] },
		{ markers: [{ ...markers[0], at: [4, 10] }] },
	];
	for (const change of changed) {
		const result = check(scene({ parts: [{ ...plot(), ...change }] }), stage);
		assert.deepEqual(result.bad, []);
		assert.ok(result.scene.parts);
	}
	assert.ok(check(scene({ hidden: [] }), stage).scene.parts);
	assert.ok(check(scene({ hidden: ["p.unknown"] }), stage).bad.length);
});
