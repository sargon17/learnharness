import { Value } from "typebox/value";
import { directStoryInput, type DirectStory, type DirectStoryInput } from "../agent/tools/story.ts";
import { storyLines } from "../agent/story-writer.ts";
import type { StoryService } from "./stories.ts";

/** One tutor turn owns the draft. Only the server can mint the playback id. */
export function directStory(chatId: string, stories: StoryService): DirectStory {
	let current: { callId: string; id: string; lines: ReturnType<typeof storyLines>; done: () => void; fail: () => void } | undefined;

	function open(callId: string, input: DirectStoryInput, abort: () => void) {
		let draft!: Omit<NonNullable<typeof current>, "id" | "callId">;
		const { title, topic, why, action } = input;
		const id = stories.start(chatId, { title, topic, why, action, learner: "" }, (sink, signal) => {
			const lines = storyLines(sink);
			return new Promise<void>((resolve, reject) => {
				const stop = () => {
					resolve();
					abort();
				};
				signal.addEventListener("abort", stop, { once: true });
				draft = {
					lines,
					done() {
						signal.removeEventListener("abort", stop);
						resolve();
					},
					fail() {
						signal.removeEventListener("abort", stop);
						reject(Error("The tutor stopped writing the story."));
					},
				};
			});
		});
		if (!draft) throw Error("The story could not start.");
		current = { id, callId, ...draft };
		return current;
	}

	return {
		update(callId, args, abort) {
			if (!current) {
				if (!Value.Check(directStoryInput, args)) return;
				open(callId, args, abort);
			}
			if (current?.callId !== callId || typeof args.script !== "string") return;
			current.lines.update(args.script);
			return current.id;
		},
		finish(callId, input) {
			const draft = current ?? open(callId, input, () => {});
			if (draft.callId !== callId) throw Error("A story is already streaming.");
			try {
				draft.lines.finish(input.script);
				draft.done();
				return draft.id;
			} catch (e) {
				draft.fail();
				throw e;
			} finally {
				current = undefined;
			}
		},
		interrupt() {
			current?.fail();
			current = undefined;
		},
	};
}
