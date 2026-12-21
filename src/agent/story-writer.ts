/**
 * The story writer: one tool-less model call (the side-question call, role "storyWriter")
 * that streams a plan line and then one JSON line per scene, and a second call
 * that writes one broken scene again. The brief is src/agent/prompts/story-writer.md.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Usage } from "@earendil-works/pi-ai";
import { PATHS } from "../../config.ts";
import { checkScene } from "../core/story-scene.ts";
import type { StoryScene } from "../core/story.ts";
import type { PiEngine } from "./models.ts";
import { streamSideAnswer } from "./side-chat.ts";

const readPrompt = (name: string) => fs.readFileSync(path.join(PATHS.root, "src", "agent", "prompts", name), "utf-8");
let format: string | undefined;
const storyFormat = () => (format ??= readPrompt("story-format.md").trimEnd());
let brief: string | undefined;
const storyWriterInstructions = () => (brief ??= readPrompt("story-writer.md").replace("{{story-format}}", storyFormat));

export const storyGuide =
	() => `Story guide for this request only. Write the script yourself using this conversation. Call story with title, topic, why, action, then script last. Inside script use JSON Lines only. Start immediately with {"plan":{"idea":"One sentence to remember."}}, then one scene per line. Scene key order is title, say, wait, parts, hidden, moves.

Open on the learner's concrete example in motion. Within three scenes establish the problem and why it matters. Cover prerequisites, mechanism, reasons and limits. Length follows the subject. For new developments cover origins, alternatives, timing, costs, critics and availability. Ground claims in evidence and flag uncertainty.
Each chapter uses one persistent picture. Follow a request, vary an experiment, grow a system, solve a mystery, compare approaches or break a mistaken prediction. Connect chapters through the question left open. Start a new stage when the picture changes. Prefer a flow above the state it affects. Use a plot when the viewer needs to see how one quantity changes with another, compare trends or see a threshold. Use bars for category totals. Keep visuals synchronized with narration. Change one thing per thought, show causes before names, define terms on first use, demonstrate fully once then show differences. Speak directly to the viewer in short varied sentences.
At most two questions per chapter. One prediction per story if useful. Show all evidence without highlighting the answer, end on the question with wait, resolve visually next scene. Close the opening case and give a practical next step.

${storyFormat()}`;

/** What the writer is asked: everything the tutor put in the tool call except why and action. */
export interface StoryBrief {
	title: string;
	topic: string;
	learner: string;
	facts?: string;
}

export function briefText(b: StoryBrief): string {
	return [
		`Explain: ${b.topic}`,
		`Title of the story: ${b.title}`,
		`What this learner already knows and where they struggle: ${b.learner}`,
		...(b.facts ? [`Facts to use. They were researched or are newer than your training; trust them over your memory:\n${b.facts}`] : []),
	].join("\n\n");
}

export interface WriterCall {
	engine: PiEngine;
	chatId: string;
	signal: AbortSignal;
	/** Every model call's usage, also from failed ones. */
	onUsage: (usage: Usage) => void;
}

/** Both tool arguments and side answers arrive as cumulative text. */
export function storyLines(call: { onSay: (say: string) => void; onLine: (line: string) => void }) {
	let seen = "";
	let line = "";
	let early: string | undefined;
	const take = (chunk: string) => {
		line += chunk;
		for (let i; (i = line.indexOf("\n")) >= 0; line = line.slice(i + 1), early = undefined) {
			if (line.slice(0, i).trim()) call.onLine(line.slice(0, i));
		}
		// The narration comes before the drawing, so the voice can start while the model still writes.
		const say = !early && line.match(/"say"\s*:\s*("(?:[^"\\]|\\.)*")/)?.[1];
		if (say) {
			try {
				early = (JSON.parse(say) as string).replace(/\{(\w+)\}\s+/g, "{$1}");
				call.onSay(early);
			} catch {
				/* the finished line is checked anyway */
			}
		}
	};
	return {
		update(text: string) {
			if (!text.startsWith(seen)) return;
			take(text.slice(seen.length));
			seen = text;
		},
		finish(text: string) {
			if (!text.startsWith(seen)) throw Error("The story changed while streaming.");
			take(text.slice(seen.length));
			if (line.trim()) call.onLine(line);
		},
	};
}

/** Streams the story. `onSay` fires once per scene as soon as its narration is complete, while the
 *  line is still being written; `onLine` fires with each finished line. */
export async function writeStory(
	call: WriterCall & { brief: StoryBrief; onSay: (say: string) => void; onLine: (line: string) => void },
): Promise<void> {
	const lines = storyLines(call);
	const result = await streamSideAnswer({
		engine: call.engine,
		instructions: storyWriterInstructions(),
		turns: [{ role: "user", text: briefText(call.brief) }],
		signal: call.signal,
		chatId: call.chatId,
		runId: randomUUID(),
		role: "storyWriter",
		onText: lines.update,
	});
	if (result.usage) call.onUsage(result.usage);
	if (result.outcome === "error") throw new Error(result.errorMessage ?? "The model did not answer");
	if (result.outcome === "aborted") return;
	lines.finish(result.text);
}

/** One scene that cannot be drawn is written again, only that scene. */
export async function repairScene(
	call: WriterCall & { topic: string; raw: string; bad: string[]; stage?: StoryScene },
): Promise<StoryScene> {
	const ask =
		`This is one scene of a story about: ${call.topic}\n\n${call.raw}\n\n` +
		(call.stage ? `Unless it has its own parts, it acts on this stage: ${JSON.stringify(call.stage.parts)}\n\n` : "") +
		`It cannot be drawn: ${call.bad.join("; ")}.\nOutput only this one scene, corrected, as one JSON line. Keep its narration.`;
	const result = await streamSideAnswer({
		engine: call.engine,
		instructions: storyWriterInstructions(),
		turns: [{ role: "user", text: ask }],
		signal: call.signal,
		chatId: call.chatId,
		runId: randomUUID(),
		role: "storyWriter",
	});
	if (result.usage) call.onUsage(result.usage);
	if (result.outcome !== "done") throw new Error(result.errorMessage ?? "The repair did not finish");
	const { scene, bad } = checkScene(result.text.slice(result.text.indexOf("{"), result.text.lastIndexOf("}") + 1), call.stage);
	if (bad.length) throw new Error(bad.join("; "));
	return scene;
}
