import type { StageHost } from "./story-stage";

export interface TracedCode {
	id: string;
	lines: string[];
	trace: string[];
}

interface Cue {
	t: number;
	act: string;
	to: string;
	value?: string;
}

/** Only the supplied trace is replayed. The source is always inert text. */
export function codeTrace(code: TracedCode, id: (name: string) => string, host: StageHost) {
	const { lines, trace } = code;
	const names = [...trace, "Output"];
	const initial = { at: -Infinity, line: -1, values: names.map(() => "—") };
	const frames = [initial];
	let displayed: typeof initial | undefined;
	const frameAt = (t: number) => frames.findLast((frame) => frame.at <= t) ?? initial;
	const slot = (n: number) => id(`~value${n}`);
	const row = (n: number) => id(`~line${n}`);

	function append(cues: Cue[]) {
		for (const { t, act, to, value } of cues) {
			const previous = frames.at(-1)!;
			const frame = { at: t, line: previous.line, values: [...previous.values] };
			const key = to.slice(code.id.length + 1);
			if (act === "focus") frame.line = Number(key.slice(1));
			else frame.values[key === "out" ? trace.length : Number(key.slice(1))] = value!;
			frames.push(frame);
		}
	}

	function render(t: number) {
		const frame = frameAt(t);
		if (displayed === frame) return;
		if (frame.line !== displayed?.line) {
			if (displayed && displayed.line >= 0) host.el(row(displayed.line))?.setAttribute("data-active", "false");
			if (frame.line >= 0) host.el(row(frame.line))?.setAttribute("data-active", "true");
		}
		frame.values.forEach((value, i) => {
			if (displayed?.values[i] === value) return;
			const el = host.el(slot(i));
			if (el) el.textContent = value;
		});
		displayed = frame;
	}

	let described: typeof initial | undefined;
	let label = "";
	function description(t: number) {
		const frame = frameAt(t);
		if (described === frame) return label;
		described = frame;
		const { line, values } = frame;
		const active = line < 0 ? "" : `Executing line ${line + 1}: ${lines[line]}. `;
		label = active + names.map((name, i) => `${name}: ${values[i]}`).join(". ") + ". Code: " + lines.join("\n");
		return label;
	}

	function draw(width: number, escape: (text: string) => string) {
		const step = Math.min(115, Math.floor((1160 - 92 * (trace.length + 1)) / lines.length));
		const size = Math.min(65, step * 0.68, (width - 112) / (Math.max(...lines.map((l) => l.length)) * 0.6));
		const bottom = lines.length * step + 36;
		const source = lines
			.map(
				(line, i) => `<g class="trace-line" id="${row(i)}" transform="translate(0 ${18 + i * step})">
			<rect x="10" width="${width - 20}" height="${step - 4}" rx="14"/>
			<text x="50" y="${step / 2 + size * 0.32}" text-anchor="middle" font-size="46">${i + 1}</text>
			<text class="m" data-source="" x="98" y="${step / 2 + size * 0.32}" font-size="${size}">${escape(line)}</text>
		</g>`,
			)
			.join("");
		const values = names
			.map(
				(name, i) => `<g transform="translate(0 ${bottom + 42 + i * 92})">
			<path d="M0 0 H${width}" stroke="currentColor" opacity=".18" stroke-width="3"/>
			<text x="15" y="64" font-size="51" font-weight="550">${escape(name)}</text>
			<text id="${slot(i)}" class="m" x="${width - 15}" y="64" text-anchor="end" font-weight="650" font-size="54">—</text>
		</g>`,
			)
			.join("");
		return {
			h: bottom + 42 + (trace.length + 1) * 92,
			svg: `<rect width="${width}" height="${bottom}" rx="22" fill="currentColor" opacity=".06"/>${source}${values}`,
		};
	}
	return { append, render, description, draw };
}
