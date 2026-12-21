import { highlight, type HighlightResult } from "./prism";

// Each source version has its own SVG nodes. A late grammar can color those nodes
// without touching the currently visible version or changing playback timing.
export function colorStoryCode(root: Element, language: string) {
	const lines = Array.from(root.querySelectorAll("text[data-source]"));
	if (!lines.length) return;
	const source = lines.map((line) => line.textContent).join("\n");
	const paint = ({ tokens }: HighlightResult) => {
		if (tokens.length !== lines.length) return;
		lines.forEach((line, i) => {
			const runs = tokens[i]!;
			if (!runs.some((run) => run.color)) return;
			line.replaceChildren(
				...runs.map(({ content, color }) => {
					if (!color) return content;
					const span = line.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "tspan");
					span.textContent = content;
					span.style.fill = color;
					return span;
				}),
			);
		});
	};
	const result = highlight(source, language, paint);
	if (result) paint(result);
}
