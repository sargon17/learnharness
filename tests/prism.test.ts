import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { code, highlight, type HighlightResult } from "../lib/prism.ts";
import { grammars } from "../lib/prism-grammars.ts";
import { colorStoryCode } from "../lib/story-syntax.ts";
import { createStage } from "../lib/story-stage.ts";
import { problems } from "../src/core/story-scene.ts";

function color(source: string, language: string) {
	return new Promise<HighlightResult>((resolve) => {
		const result = highlight(source, language, resolve);
		if (result) resolve(result);
	});
}
test("a cold grammar preserves streaming updates, multiline strings and whitespace", async () => {
	const source = 's = """<span>\n   & text"""\n\nprint(s)\n';
	const results = await Promise.all([color(source.slice(0, 8), "py"), color(source, "Python")]);
	for (const [i, result] of results.entries()) {
		assert.equal(result.tokens.map((line) => line.map((token) => token.content).join("")).join("\n"), i ? source : source.slice(0, 8));
	}
	assert.equal(results[1]!.tokens[1]![0]!.color, "var(--lh-syntax-string)");
	assert.deepEqual(highlight(source, "python"), results[1]);
	assert.deepEqual(highlight("<img>", "__proto__"), { tokens: [[{ content: "<img>" }]] });
});
test("local grammars and their aliases resolve", async () => {
	for (const [[name, ...aliases], load] of grammars) {
		const syntax = (await load()).default;
		assert.equal(syntax.displayName, name);
		assert.deepEqual(syntax.aliases, aliases);
		assert.ok(code.supportsLanguage(name));
	}
	for (const language of ["c++", "C#", "js", "ts", "java", "matlab", "r", "sql", "rust", "bash"]) {
		const result = await color("x = 42", language);
		assert.ok(
			result.tokens.flat().some((t) => t.color),
			language,
		);
	}
});
test("ordinary story source and replacements retain literal text and separate colors", async () => {
	await color("print(1)", "python");
	const { document } = parseHTML("<html><body><svg id='cam'></svg></body></html>");
	const stage = createStage({
		el: () => null,
		insert: (id, html) => document.getElementById(id)!.insertAdjacentHTML("beforeend", html),
		highlight: (id, language) => colorStoryCode(document.getElementById(id)!, language),
	});
	const part = { id: "c", kind: "code", language: "python", lines: ['print("<b>")'] };
	const scene = {
		title: "Example",
		say: "{now}Replace it.",
		parts: [part],
		moves: [["now", "change", "c.l0", "print(42)"]] as [string, string, string, string][],
	};
	assert.deepEqual(problems(scene), []);
	assert.ok(problems({ ...scene, parts: [{ ...part, language: 123 }] }).some((error) => error.includes("language")));
	stage.add({ scene, words: [{ text: "Replace", mark: "now", start: 0, end: 1 }], length: 2 });
	const lines = Array.from(document.querySelectorAll("text[data-source]"));
	assert.deepEqual(
		lines.map((line) => line.textContent),
		[part.lines[0], "print(42)"],
	);
	assert.ok(lines.every((line) => line.querySelector("tspan")));
	assert.equal(document.querySelector("b"), null);
});
