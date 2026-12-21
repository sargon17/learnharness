"use client";

import { createContext, memo, useContext, useEffect, useState, type ReactNode } from "react";
import { code, grammarLoaded, highlight, type HighlightResult } from "@/lib/prism";

export const InlineLanguage = createContext("");

// Streamdown can parse each paragraph separately. Only borrow a language
// when the surrounding message gives one unambiguous hint.
export function fenceLanguage(markdown: string): string {
	if (!markdown.includes("```") && !markdown.includes("~~~")) return "";
	let fence = "";
	let language = "";
	for (const match of markdown.matchAll(/^ {0,3}(`{3,}|~{3,})(.*)$/gm)) {
		const [, marker = "", info = ""] = match;
		if (fence) {
			if (marker.startsWith(fence) && !info.trim()) fence = "";
			continue;
		}
		fence = marker;
		const name = info.trim().split(/\s+/, 1)[0]!.toLowerCase();
		if (!code.supportsLanguage(name) || (language && language !== name)) return "";
		language = name;
	}
	return language;
}

export function inlineLanguage(source: string, hint: string): string {
	if (source.length > 512 || /[\r\n]/.test(source)) return "";
	const text = source.trim();
	if (/^(?:select\s+.+\s+from\s+\S|insert\s+into\s+\S|update\s+\S+\s+set\s+\S|delete\s+from\s+\S|create\s+table\s+\S)/i.test(text))
		return "sql";
	if (/^(?:(?:const|let|var)\s+[$\w]+\s*=|(?:async\s+)?function\s+[$\w]+\s*\()/.test(text) || /=>/.test(text)) return "javascript";
	if (/^(?:print\s*\(|(?:async\s+)?def\s+\w+\s*\(|from\s+[\w.]+\s+import\s+)/.test(text)) return "python";
	return /[()=;{}]/.test(text) ? hint : "";
}

const Tokens = memo(function Tokens({ source, language }: { source: string; language: string }) {
	// Source and language form the React key. A late grammar can only
	// update the snippet that requested it, even while Markdown streams.
	const [result, setResult] = useState<HighlightResult | null>(() => (grammarLoaded(language) ? highlight(source, language) : null));
	useEffect(() => {
		if (result) return;
		let active = true;
		const ready = (next: HighlightResult) => {
			if (active) setResult(next);
		};
		const current = highlight(source, language, ready);
		if (current) ready(current);
		return () => {
			active = false;
		};
	}, [source, language, result]);
	const line = result?.tokens[0];
	if (!line?.some((token) => token.color)) return source;
	return line.map(({ content, color }, index) =>
		color ? (
			<span key={index} style={{ color }}>
				{content}
			</span>
		) : (
			content
		),
	);
});

export function InlineSyntax({ children }: { children: ReactNode }) {
	const hint = useContext(InlineLanguage);
	const language = typeof children === "string" ? inlineLanguage(children, hint) : "";
	return typeof children === "string" && language ? (
		<Tokens key={language + ":" + children} source={children} language={language} />
	) : (
		children
	);
}
