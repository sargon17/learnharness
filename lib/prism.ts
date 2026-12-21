import type { CodeHighlighterPlugin } from "streamdown";
import type { ElementContent, RootContent } from "hast";
import { refractor, type Syntax } from "refractor/core";
import { grammars } from "./prism-grammars";

export type HighlightResult = NonNullable<ReturnType<CodeHighlighterPlugin["highlight"]>>;
type Loader = () => Promise<{ default: Syntax }>;
const languages = new Map<string, { name: string; load: Loader }>();
for (const [names, load] of grammars) {
	for (const alias of names) languages.set(alias, { name: names[0], load });
}
for (const [alias, name] of [
	["c++", "cpp"],
	["c#", "csharp"],
	["f#", "fsharp"],
	["shellscript", "bash"],
	["golang", "go"],
] as const) {
	languages.set(alias, languages.get(name)!);
}

const styles = new Map<string, string>();
for (const [role, types] of Object.entries({
	comment: "comment prolog doctype cdata",
	keyword: "keyword atrule important",
	string: "string char attr-value regex inserted",
	number: "number boolean constant symbol deleted",
	function: "function function-name class-name builtin tag selector property attr-name",
	operator: "operator entity url",
}))
	for (const type of types.split(" ")) styles.set(type, "var(--lh-syntax-" + role + ")");

function tokensFor(source: string, name: string): HighlightResult {
	const tokens: HighlightResult["tokens"] = [[]];
	function collect(nodes: (RootContent | ElementContent)[], color?: string) {
		for (const node of nodes) {
			if (node.type === "element") {
				const types = node.properties.className;
				const style = Array.isArray(types) ? types.map((type) => styles.get(String(type))).find(Boolean) : undefined;
				collect(node.children, style ?? color);
			} else if (node.type === "text") {
				for (const [i, content] of node.value.split("\n").entries()) {
					if (i) tokens.push([]);
					if (content) tokens.at(-1)!.push({ content, color });
				}
			}
		}
	}
	collect(refractor.highlight(source, name).children);
	return { tokens };
}

export function grammarLoaded(language: string): boolean {
	const grammar = languages.get(language);
	return !!grammar && refractor.registered(grammar.name);
}

export function highlight(source: string, language: string, ready?: (result: HighlightResult) => void): HighlightResult | null {
	const grammar = languages.get(language.trim().toLowerCase());
	const plain = () => ({ tokens: source.split("\n").map((content) => [{ content }]) });
	if (!grammar) return plain();
	const tokenize = () => {
		try {
			return tokensFor(source, grammar.name);
		} catch {
			return plain();
		}
	};
	if (refractor.registered(grammar.name)) return tokenize();
	void grammar
		.load()
		.then(({ default: syntax }) => refractor.register(syntax))
		.then(
			() => ready?.(tokenize()),
			() => ready?.(plain()),
		);
	return null;
}

// Streamdown requires this literal plugin name even with a custom tokenizer.
export const code: CodeHighlighterPlugin = {
	name: "shiki",
	type: "code-highlighter",
	getSupportedLanguages: () => [...languages.keys()] as ReturnType<CodeHighlighterPlugin["getSupportedLanguages"]>,
	getThemes: () => ["github-light", "github-dark"],
	supportsLanguage: (language) => languages.has(language.toLowerCase()),
	highlight: ({ code, language }, ready) => highlight(code, language, ready),
};
