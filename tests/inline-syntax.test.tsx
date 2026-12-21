import React from "react";
(globalThis as Record<string, unknown>).React = React;
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { MessageResponse } from "../components/ai-elements/message.tsx";
import { fenceLanguage, inlineLanguage } from "../components/inline-syntax.tsx";
import { highlight } from "../lib/prism.ts";

test("inline hints require recognizable syntax, even with a nearby fence", () => {
	for (const text of ["package.json", "user.name", "npm install", "src/index.ts", "42", "plain text", "const x = " + "1".repeat(512)]) {
		assert.equal(inlineLanguage(text, "js"), "");
	}
	assert.equal(inlineLanguage("size === 42", ""), "");
	assert.equal(inlineLanguage("size === 42", "js"), "js");
	assert.equal(inlineLanguage("SELECT * FROM users", "js"), "sql");
	assert.equal(inlineLanguage('print("Hello")', "js"), "python");
	assert.equal(inlineLanguage("const size = 42;", ""), "javascript");
});

test("only borrow a supported, unambiguous fence language", () => {
	assert.equal(fenceLanguage("~~~JS startLine=2\ncode\n~~~"), "js");
	assert.equal(fenceLanguage("````py\n```js\n```\n````"), "py");
	assert.equal(fenceLanguage("```js\nx\n```\n```py\ny\n```"), "");
	assert.equal(fenceLanguage("```does-not-exist\nx\n```"), "");
});

test("inline Prism spans preserve literal Markdown code, punctuation and plain identifiers", async () => {
	for (const language of ["javascript", "sql", "python"]) {
		await new Promise<void>((resolve) => {
			if (highlight("", language, () => resolve())) resolve();
		});
	}
	const samples = ['const x = "<img>";', "SELECT * FROM users", 'print("Hello")', "size === 42", "user.name", "package.json"];
	const md = samples.map((s) => "`" + s + "`.").join(" ") + "\n\n```js\nconst x = 1;\n```";
	const { document } = parseHTML(renderToStaticMarkup(<MessageResponse mode="static">{md}</MessageResponse>));
	const snippets = [...document.querySelectorAll('code[data-streamdown="inline-code"]')];
	assert.deepEqual(
		snippets.map((node) => node.textContent),
		samples,
	);
	assert.deepEqual(
		snippets.map((node) => !!node.querySelector('span[style*="--lh-syntax"]')),
		[true, true, true, true, false, false],
	);
	assert.equal(document.querySelector("img"), null);
	assert.equal(document.querySelector("p")?.textContent, samples.join(". ") + ".");
});
