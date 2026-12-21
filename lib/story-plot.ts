type Point = [number, number];
type Axis = { label: string; ticks: number[] };

export interface StagePlot {
	id: string;
	x: Axis;
	y: Axis;
	lines: { id: string; label?: string; dashed?: boolean; points: Point[] }[];
	markers?: { id: string; label?: string; at: Point }[];
}

type Paint = (name: string, role: string, target: string, part: string, svg: string, options?: Record<string, unknown>) => string;
type Group = (name: string, x: number, y: number, svg: string, target: string) => string;
type Text = (x: number, y: number, value: unknown, size: number, attributes?: string) => string;

export function drawPlot(plot: StagePlot, width: number, paint: Paint, group: Group, text: Text) {
	const { id, x, y, lines, markers = [] } = plot;
	const size = 53;
	const left = Math.max(130, Math.max(...y.ticks.map((tick) => String(tick).length)) * size * 0.6 + 28);
	const right = width - Math.max(40, Math.max(...x.ticks.map((tick) => String(tick).length)) * size * 0.31 + 4);
	const top = 124;
	const bottom = 755;
	const scale = (ticks: number[], start: number, end: number) => {
		const min = Math.min(...ticks);
		const span = Math.max(...ticks) - min || 1;
		return (value: number) => start + ((value - min) / span) * (end - start);
	};
	const sx = scale(x.ticks, left, right);
	const sy = scale(y.ticks, bottom, top);
	const map = ([a, b]: Point): Point => [sx(a), sy(b)];
	const path = (points: Point[], stroke: number, dashed = false) =>
		`<polyline points="${points.map(([a, b]) => `${a},${b}`).join(" ")}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"${dashed ? ' stroke-dasharray="15 15"' : ""}/>`;
	const dot = ([a, b]: Point, radius: number) =>
		`<circle cx="${a}" cy="${b}" r="${radius}" fill="currentColor" style="stroke:var(--story-paper)" stroke-width="5"/>`;
	const mid = 'text-anchor="middle"';
	const end = 'text-anchor="end"';
	const halo = 'paint-order="stroke" style="stroke:var(--story-paper);stroke-width:9;stroke-linejoin:round"';
	const axis = (name: string, svg: string, role = "plotInk") => paint(`${id}~axis.${name}`, role, id, id, svg);
	const axes =
		axis("y", text(left, 58, y.label, size)) +
		axis("x", text((left + right) / 2, bottom + 154, x.label, size, mid)) +
		y.ticks
			.map(
				(tick, i) =>
					axis(
						`h${i}`,
						path(
							[
								[left, sy(tick)],
								[right, sy(tick)],
							],
							3,
						),
						"plotGrid",
					) + axis(`yt${i}`, text(left - 20, sy(tick) + 17, tick, size, end)),
			)
			.join("") +
		x.ticks.map((tick, i) => axis(`xt${i}`, text(sx(tick), bottom + 66, tick, size, mid))).join("") +
		axis(
			"edge",
			path(
				[
					[left, top],
					[left, bottom],
					[right, bottom],
				],
				5,
			),
			"plotAxis",
		);

	// Place labels once using the completed drawing so reveals never move existing labels.
	const segments = lines.flatMap(({ points }) => points.slice(1).map((point, i) => [map(points[i]!), map(point)] as const));
	const dots = markers.map(({ at }) => map(at));
	for (const [a, b] of dots)
		segments.push(
			[
				[left, b],
				[a, b],
			],
			[
				[a, b],
				[a, bottom],
			],
		);
	const labels: { x: number; y: number; w: number }[] = [];
	const place = (label: string, anchors: Point[]) => {
		const w = Math.max(size * 0.6, label.length * size * 0.61);
		const candidates = anchors.flatMap(([a, b]) =>
			[-33, 38, -66, 73].map((dy) => ({
				x: Math.max(left + w / 2 + 5, Math.min(right - w / 2 - 5, a)),
				y: b + dy,
				w,
			})),
		);
		const cost = ({ x, y }: (typeof labels)[number]) => {
			const l = x - w / 2 - 5,
				r = x + w / 2 + 5,
				t = y - 28,
				b = y + 28;
			let score = y < top - 4 || y > bottom - 25 ? 100 : 0;
			for (const label of labels) if (Math.abs(label.x - x) < (label.w + w) / 2 + 12 && Math.abs(label.y - y) < 58) score += 100;
			for (const [px, py] of dots) if (px >= l - 14 && px <= r + 14 && py >= t - 14 && py <= b + 14) score += 100;
			for (const [[ax, ay], [bx, by]] of segments) {
				const dx = bx - ax;
				const start = dx ? Math.max(0, Math.min((l - ax) / dx, (r - ax) / dx)) : 0;
				const end = dx ? Math.min(1, Math.max((l - ax) / dx, (r - ax) / dx)) : 1;
				if (start > end || (!dx && (ax < l || ax > r))) continue;
				const ya = ay + (by - ay) * start,
					yb = ay + (by - ay) * end;
				if (Math.min(ya, yb) <= b && Math.max(ya, yb) >= t) score += 10;
			}
			return score;
		};
		const chosen = candidates.reduce((best, candidate) => (cost(candidate) < cost(best) ? candidate : best));
		labels.push(chosen);
		return text(chosen.x, chosen.y + 17, label, size, `${mid} ${halo}`);
	};
	const guides = (point: Point, vertical = true) => {
		const [a, b] = map(point);
		return (
			path(
				[
					[left, b],
					[a, b],
				],
				4,
				true,
			) +
			(y.ticks.includes(point[1]) ? "" : text(left - 20, b + 17, point[1], size, `${end} ${halo}`)) +
			(vertical
				? path(
						[
							[a, b],
							[a, bottom],
						],
						4,
						true,
					) + (x.ticks.includes(point[0]) ? "" : text(a, bottom + 66, point[0], size, `${mid} ${halo}`))
				: "")
		);
	};
	const curves = lines
		.map((curve) => {
			const target = `${id}.${curve.id}`;
			const points = curve.points.map(map);
			const label = curve.label
				? paint(
						`${target}.label`,
						"plotInk",
						target,
						id,
						place(
							curve.label,
							(points[0]![1] < points.at(-1)![1] ? [0.16, 0.84, 0.55, 0.36] : [0.84, 0.16, 0.55, 0.36]).flatMap((ratio) =>
								points.slice(1).map(([bx, by], i) => {
									const [ax, ay] = points[i]!;
									return [ax + (bx - ax) * ratio, ay + (by - ay) * ratio] as Point;
								}),
							),
						),
					)
				: "";
			const pieces = points
				.slice(1)
				.map((point, i) => {
					const name = `${target}.s${i}`;
					const from = points[i]!;
					const [rawFrom, rawTo] = [curve.points[i]!, curve.points[i + 1]!];
					const projection = rawFrom[1] === rawTo[1] ? guides(rawFrom, false) : "";
					return group(
						name,
						0,
						0,
						paint(`${name}.stroke`, "plotInk", name, id, path([from, point], curve.dashed ? 8 : 10, curve.dashed)) +
							paint(
								`${name}.focus`,
								"plotFocus",
								name,
								id,
								projection + path([from, point], 15, curve.dashed) + dot(from, 14) + dot(point, 14),
							) +
							paint(`${name}.lineFocus`, "plotFocus", target, id, path([from, point], 15, curve.dashed), { row: id }),
						name,
					);
				})
				.join("");
			return group(target, 0, 0, pieces + label, target);
		})
		.join("");
	const points = markers
		.map((marker) => {
			const target = `${id}.${marker.id}`;
			const point = map(marker.at);
			const label = marker.label ? place(marker.label, [point, [point[0] + 44, point[1]], [point[0] - 44, point[1]]]) : "";
			return group(
				target,
				0,
				0,
				paint(`${target}.guides`, "plotFocus", target, id, guides(marker.at) + dot(point, 21)) +
					paint(`${target}.dot`, "plotInk", target, id, dot(point, 15) + label),
				target,
			);
		})
		.join("");
	return { h: 945, svg: axes + curves + points };
}

export function describePlot(plot: StagePlot, visible: (name: string) => boolean) {
	if (!visible(plot.id)) return undefined;
	const { x, y } = plot;
	const axes = `Plot. Horizontal axis: ${x.label}, ticks ${x.ticks.join(", ")}. Vertical axis: ${y.label}, ticks ${y.ticks.join(", ")}.`;
	const point = ([a, b]: [number, number]) => `(${a}, ${b})`;
	const lines = plot.lines.flatMap((line, i) => {
		const name = `${plot.id}.${line.id}`;
		if (!visible(name)) return [];
		const segments = line.points
			.slice(1)
			.flatMap((to, i) => (visible(`${name}.s${i}`) ? [`${point(line.points[i]!)} to ${point(to)}`] : []));
		return segments.length ? [`${line.label ?? `Line ${i + 1}`}${line.dashed ? " (dashed)" : ""}: ${segments.join("; ")}.`] : [];
	});
	const markers = (plot.markers ?? []).flatMap((marker) =>
		visible(`${plot.id}.${marker.id}`) ? [`${marker.label ?? "Marker"} at ${point(marker.at)}.`] : [],
	);
	return [axes, ...lines, ...markers].join(" ");
}
