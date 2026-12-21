import assert from "node:assert/strict";
import { test } from "node:test";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { inputAppends } from "../src/core/input-events.ts";
import { activeProblemOf, type LhMessage, toLlmMessages } from "../src/core/native-messages.ts";
import { projectView } from "../src/core/view.ts";

function call(name: string) {
	return { ...fauxAssistantMessage([fauxToolCall(name, { hidden: "solution" }, { id: "call" })], { stopReason: "toolUse" }), id: "pose" };
}

test("unfinished saved questions allow a follow-up without changing the saved record", () => {
	const messages: LhMessage[] = [{ ...call("code_question"), lhQuestions: { 0: { questionId: "q", input: { question: "Why?" } } } } as LhMessage];
	const before = JSON.stringify(messages);
	const next = inputAppends({ messages }, { type: "text", text: "Continue" });
	const replay = toLlmMessages([...messages, ...next]);
	assert.deepEqual(replay.map(m => m.role), ["assistant", "toolResult", "user"]);
	assert.equal(projectView(messages)[0]!.parts.find(p => p.archived)?.archived?.text, "Why?");
	assert.equal(JSON.stringify(messages), before);
});

test("saved problem and learner work stay readable without activating practice", () => {
	const messages: LhMessage[] = [
		call("coding_problem") as LhMessage,
		{ role: "toolResult", id: "ack", toolCallId: "call", toolName: "coding_problem", content: [], isError: false, timestamp: 1,
			details: { pluginProblem: { input: { statement: "Write a loop" } } } },
		{ role: "custom", id: "work", timestamp: 2, customType: "plugin-problem-submission", content: "saved", display: true,
			details: { submission: "for i in items", thinking: "Visit each item" } },
	];
	assert.ok(!activeProblemOf(messages));
	const view = projectView(messages);
	assert.equal(view[0]!.parts.find(p => p.archived)?.archived?.text, "Write a loop");
	assert.equal(view[1]!.parts[0]!.text, "for i in items\n\nVisit each item");
	assert.doesNotMatch(JSON.stringify(view), /solution/);
});
