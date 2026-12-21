import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, utimes } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createStoryLogos } from "../src/server/story-logos.ts";
import { createStage } from "../lib/story-stage.ts";
import { checkScene } from "../src/core/story-scene.ts";
import { logoLessons } from "./fixtures/story-logos.ts";

test("only catalog matches leave the server, concurrent lookups share downloads, cached PNGs work offline", async (t) => {
	const dir = await mkdtemp(path.join(os.tmpdir(), "logo-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const calls: string[] = [];
	let offline = false;
	t.mock.method(globalThis, "fetch", async (url: string) => {
		calls.push(url);
		if (offline) throw Error("offline");
		if (url.endsWith("/data/simple-icons.json"))
			return Response.json([
				{ title: "Node.js", slug: "nodedotjs" },
				{ title: "PostgreSQL", slug: "postgresql" },
				{ title: "Private", slug: "../private" },
			]);
		if (url.endsWith("/devicon.json"))
			return Response.json([
				{ name: "nodejs", versions: { svg: ["plain"] } },
				{ name: "matlab", versions: { svg: ["plain"] } },
				{ name: "other", versions: { svg: ["original"] } },
			]);
		const svg = url.endsWith("postgresql.svg")
			? '<svg><image href="file:///not-allowed"/></svg>'
			: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="6"/></svg>';
		return new Response(svg, { headers: { "Content-Type": "image/svg+xml" } });
	});
	const get = createStoryLogos(dir);
	const [a, b] = await Promise.all([get("Node.js"), get("NodeJS")]);
	assert.ok(a);
	assert.equal(a.subarray(1, 4).toString(), "PNG");
	assert.deepEqual(a, b);
	const base = "https://cdn.jsdelivr.net/npm/";
	const simple = base + "simple-icons@latest";
	const plain = base + "devicon@latest";
	assert.deepEqual(calls, [simple + "/data/simple-icons.json", simple + "/icons/nodedotjs.svg"]);
	assert.ok(await get("MATLAB"));
	for (const name of ["My personal lesson", "../nodejs", "https://example.com", "Node.js API", "constructor", "Private", "other"])
		assert.equal(await get(name), undefined);
	assert.deepEqual(calls.slice(2), [plain + "/devicon.json", plain + "/icons/matlab/matlab-plain.svg"]);
	assert.equal(await get("Postgres"), undefined);
	assert.ok(calls.at(-1)?.endsWith("/postgresql.svg"));
	offline = true;
	assert.deepEqual(await createStoryLogos(dir)("Node.js"), a);
	assert.equal(calls.length, 5);
	for (const name of ["catalog.json", "nodedotjs.png"]) await utimes(path.join(dir, "simple-icons", name), 0, 0);
	assert.deepEqual(await createStoryLogos(dir)("Node.js"), a);
	assert.equal(calls.length, 7);
	assert.equal(await createStoryLogos(path.join(dir, "empty"))("Node.js"), undefined);
});
test("flow and pair labels keep fallback icons and independent logo slots on changes", () => {
	const html: string[] = [];
	const stage = createStage({ insert: (_, s) => html.push(s), el: () => null });
	for (const lesson of Object.values(logoLessons)) {
		const { scene, bad } = checkScene(JSON.stringify(lesson[0]));
		assert.deepEqual(bad, []);
		stage.add({ scene, length: 5, words: [] });
	}
	stage.add({
		scene: { title: "Switch", say: "{now}Replace it.", moves: [["now", "change", "f.api", 'Go"<']] },
		words: [{ text: "Replace", mark: "now", start: 0, end: 1 }],
		length: 2,
	});
	const markup = html.join("");
	assert.deepEqual(
		[...markup.matchAll(/data-story-logo="([^"]*)"/g)].map((m) => m[1]),
		["React", "Vue", "React", "Node.js", "PostgreSQL", "Go&#34;&#60;"],
	);
	assert.ok(markup.includes('stroke="currentColor"'));
});
