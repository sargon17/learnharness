import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyFeed, feedStep, parseStoryEvent } from "../lib/story-feed.ts";
import { createStage } from "../lib/story-stage.ts";
import { problems } from "../src/core/story-scene.ts";
import { parseSay } from "../src/core/story-speech.ts";
import type { PlayableScene, StoryEvent, StoryScene } from "../src/core/story.ts";
import { plots } from "./fixtures/story-plots.ts";

function playable(scene: StoryScene): PlayableScene {
	const words = parseSay(scene.say).map(({ text, mark }, i) => ({ text, mark, start: i / 4, end: (i + 1) / 4 }));
	return { scene, words, length: words.length / 4 + 0.5 + (scene.wait ?? 0) };
}

const passCue = (scene: PlayableScene, mark: string) => scene.words.find((word) => word.mark === mark)!.start;
const event = (id: number, body: StoryEvent) => parseStoryEvent(JSON.stringify(body), String(id))!;

for (const [name, fixtures] of Object.entries(plots)) {
	test(`${name} plot streams the answer after the prediction and restores cues on seek and replay`, () => {
		const [prediction, answer] = fixtures.map(playable) as [PlayableScene, PlayableScene];
		assert.deepEqual(problems(prediction.scene), []);
		assert.deepEqual(problems(answer.scene, prediction.scene), []);

		const markup: string[] = [];
		const stage = createStage({ insert: (_into, html) => markup.push(html), el: () => null }, "plot-");
		let feed = feedStep(emptyFeed, event(0, { type: "planned" }));
		const append = (next: ReturnType<typeof event>) => {
			feed = feedStep(feed, next);
			while (stage.scenes.length < feed.scenes.length) stage.add(feed.scenes[stage.scenes.length]!);
		};
		const first = event(1, { type: "scene", scene: prediction });
		append(first);
		assert.equal(stage.duration, prediction.length);
		assert.equal(stage.scenes.length, 1);
		const guessing = prediction.length - prediction.scene.wait! / 2;
		assert.equal(stage.think(guessing), 0.5);
		assert.equal(stage.sceneAt(guessing), 0);
		const beforeAnswer = stage.state(guessing, true);
		const question = stage.description(guessing)!;
		assert.match(question, /Horizontal axis/);
		assert.doesNotMatch(question, /Marker at|B at/);
		const sceneMarkup = markup.join("");
		assert.match(sceneMarkup, /<polyline /);

		const second = event(2, { type: "scene", scene: answer });
		append(second);
		append(first);
		append(second);
		append(event(3, { type: "done" }));
		assert.equal(feed.done, true);
		assert.equal(stage.scenes.length, 2);
		assert.equal(stage.scenes[1]?.start, prediction.length);
		assert.equal(stage.duration, prediction.length + answer.length);
		assert.equal(stage.sceneAt(prediction.length), 1);
		assert.equal(stage.think(prediction.length), 0);
		assert.equal(markup.join(""), sceneMarkup);
		assert.deepEqual(stage.state(guessing, true), beforeAnswer);
		assert.match(stage.description(stage.duration)!, /Marker at|B at/);
		assert.equal(stage.description(guessing), question);

		for (const [mark, action, target] of prediction.scene.moves) {
			assert.equal(action, "show");
			const start = passCue(prediction, mark);
			assert.equal(stage.state(start - 0.01, true)[`plot-s0.${target}`]?.o, 0, target);
			assert.equal(stage.state(start, true)[`plot-s0.${target}`]?.o, 1, target);
		}
		for (const [mark, action, target] of answer.scene.moves) {
			const start = prediction.length + passCue(answer, mark);
			const focus = /\.s\d+$/.test(target) ? ".focus" : ".dot";
			const key = `plot-s0.${target}${action === "focus" ? focus : ""}`;
			const property = action === "show" ? "o" : "f";
			assert.equal(stage.state(start - 0.01, true)[key]?.[property], 0, target);
			assert.equal(stage.state(start, true)[key]?.[property], 1, target);
		}

		const replay = createStage({ insert() {}, el: () => null }, "plot-");
		for (const scene of feed.scenes) replay.add(scene);
		for (const time of [0, guessing, prediction.length, stage.duration, guessing, 0]) {
			assert.deepEqual(stage.state(time, true), replay.state(time, true));
			assert.deepEqual(stage.caption(time), replay.caption(time));
		}
	});
}

test("plot segment visibility follows its parent without revealing hidden geometry on focus", () => {
	const stage = createStage({ insert() {}, el: () => null });
	const scene: StoryScene = {
		...plots.motion![0]!,
		say: "{a}Start {b}focus {c}reveal {d}hide {e}restore",
		hidden: ["p.cart.s1", "p.stop", "p.end"],
		moves: [
			["a", "focus", "p.cart"],
			["b", "focus", "p.cart.s1"],
			["c", "show", "p.cart.s1"],
			["d", "hide", "p.cart"],
			["e", "show", "p.cart"],
		],
	};
	const item = playable(scene);
	stage.add(item);
	const at = (mark: string) => stage.description(passCue(item, mark))!;
	assert.doesNotMatch(at("b"), /\(4, 6\)/);
	assert.match(at("c"), /\(4, 6\)/);
	assert.doesNotMatch(at("d"), /Line 1/);
	assert.match(at("e"), /\(4, 6\)/);
	assert.doesNotMatch(at("a"), /\(4, 6\)/);
});
