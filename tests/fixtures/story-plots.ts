import type { StoryScene } from "../../src/core/story.ts";

export const plots: Record<string, StoryScene[]> = {
	neuron: [
		{
			title: "Neuron voltage",
			say: "This {trace}trace shows a neuron's voltage over time. When does the voltage fall fastest?",
			wait: 3,
			parts: [
				{
					id: "p",
					kind: "plot",
					x: { label: "Time (ms)", ticks: [0, 2, 3, 5] },
					y: { label: "Voltage (mV)", ticks: [-80, 0, 30] },
					lines: [{ id: "voltage", points: [[0, -70], [1, -70], [1.5, -55], [2, 30], [3, -60], [4, -80], [5, -70]] }],
					markers: [{ id: "peak", at: [2, 30] }, { id: "drop", at: [3, -60] }],
				},
			],
			hidden: ["p.voltage", "p.peak", "p.drop"],
			moves: [["trace", "show", "p.voltage"]],
		},
		{
			title: "Neuron voltage",
			say: "Look at the interval from {peak}2 to {drop}3 milliseconds. The voltage {fall}drops 90 millivolts in just one millisecond.",
			moves: [["peak", "show", "p.peak"], ["drop", "show", "p.drop"], ["fall", "focus", "p.voltage.s3"]],
		},
	],
	motion: [
		{
			title: "Motion from home",
			say: "This {trace}line shows the cart's position over time. After 2 seconds, is the cart moving or standing still?",
			wait: 3,
			parts: [
				{
					id: "p",
					kind: "plot",
					x: { label: "Time (s)", ticks: [0, 2, 4] },
					y: { label: "Position (m)", ticks: [0, 4, 8] },
					lines: [{ id: "cart", points: [[0, 0], [2, 6], [4, 6]] }],
					markers: [{ id: "stop", at: [2, 6] }, { id: "end", at: [4, 6] }],
				},
			],
			hidden: ["p.cart", "p.stop", "p.end"],
			moves: [["trace", "show", "p.cart"]],
		},
		{
			title: "Motion from home",
			say: "It {stop}stops 6 metres from home. Its position stays the {end}same along the {flat}flat line.",
			moves: [["stop", "show", "p.stop"], ["end", "show", "p.end"], ["flat", "focus", "p.cart.s1"]],
		},
	],
	books: [
		{
			title: "Textbook market",
			say: "The {supply}supply line meets {old}old demand at point {a}A. More buyers enter. Where does the {new}new demand line meet supply?",
			wait: 3,
			parts: [
				{
					id: "p",
					kind: "plot",
					x: { label: "Books", ticks: [16, 24, 40] },
					y: { label: "Price ($)", ticks: [0, 8, 18] },
					lines: [
						{ id: "supply", label: "Supply", points: [[16, 6], [40, 12]] },
						{ id: "old", label: "Old", dashed: true, points: [[16, 12], [40, 0]] },
						{ id: "new", label: "New", points: [[16, 18], [40, 6]] },
					],
					markers: [{ id: "a", label: "A", at: [24, 8] }, { id: "b", label: "B", at: [32, 10] }],
				},
			],
			hidden: ["p.supply", "p.old", "p.new", "p.a", "p.b"],
			moves: [["supply", "show", "p.supply"], ["old", "show", "p.old"], ["a", "show", "p.a"], ["new", "show", "p.new"]],
		},
		{
			title: "Textbook market",
			say: "At {meet}B, the new demand line crosses supply. 32 books sell for 10 dollars each.",
			moves: [["meet", "show", "p.b"], ["meet", "focus", "p.b"]],
		},
	],
};
