import type { StoryScene } from "../../src/core/story.ts";

export const traces = {
	loop: [
		{
			title: "First pass",
			say: "We {start}start the total at {zero}zero. The loop takes {two}two first and {add}adds it to the total, giving us {sum}two.",
			parts: [{ kind: "code", language: "python", id: "c", lines: ["total = 0", "for n in [2, 3]:", "    total += n", "print(total)"], trace: ["total", "n"] }],
			moves: [
				["start", "focus", "c.l0"],
				["zero", "change", "c.v0", "0"],
				["two", "focus", "c.l1"],
				["two", "change", "c.v1", "2"],
				["add", "focus", "c.l2"],
				["sum", "change", "c.v0", "2"],
			],
		},
		{
			title: "Second pass",
			say: "The loop goes {back}back and takes {three}three. Before we add it, what number will the program print?",
			wait: 3,
			moves: [
				["back", "focus", "c.l1"],
				["three", "change", "c.v1", "3"],
			],
		},
		{
			title: "The running total",
			say: "We {add}add three to two and get {five}five. The loop {ends}ends, so we {print}print the total, {result}five.",
			moves: [
				["add", "focus", "c.l2"],
				["five", "change", "c.v0", "5"],
				["ends", "focus", "c.l1"],
				["print", "focus", "c.l3"],
				["result", "change", "c.out", "5"],
			],
		},
	],
	branch: [
		{
			title: "Check the condition",
			say: "The {score}score starts at {seven}seven. We {check}check whether it is at least eight. What will the program print?",
			wait: 3,
			parts: [{ kind: "code", language: "python", id: "c", lines: ["score = 7", "if score >= 8:", "    score += 1", "print(score)"], trace: ["score"] }],
			moves: [
				["score", "focus", "c.l0"],
				["seven", "change", "c.v0", "7"],
				["check", "focus", "c.l1"],
			],
		},
		{
			title: "Skip the increment",
			say: "Seven is less than eight, so we skip the increment and go straight to {print}print. The output is {value}seven.",
			moves: [
				["print", "focus", "c.l3"],
				["value", "change", "c.out", "7"],
			],
		},
	],
} satisfies Record<string, StoryScene[]>;
