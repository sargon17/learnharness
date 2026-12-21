import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PATHS } from "../../config.ts";

const origin = "https://api.iconify.design";
const aliases = new Map(
	Object.entries({
		reactjs: "react",
		vuejs: "vue",
		node: "nodejs",
		postgres: "postgresql",
		js: "javascript",
		ts: "typescript",
		k8s: "kubernetes",
		golang: "go",
		mongo: "mongodb",
		py: "python",
		"c++": "c-plusplus",
		"c#": "c-sharp",
	}),
);
const validId = /^[a-z0-9][a-z0-9-]{0,80}$/;

// Match a whole label only. Never send the label, a search query or an arbitrary URL to Iconify.
function match(label: string, ids: Set<string>) {
	const key = label.trim().toLowerCase().replace(/\.js$/, "js").replace(/\s+/g, "-");
	const name = aliases.get(key) ?? key;
	return [name + "-icon", name].find((id) => ids.has(id));
}

async function download(url: string, type: string) {
	const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(4000) });
	if (!response.ok || !response.headers.get("content-type")?.startsWith(type) || !response.body) throw Error("Logo unavailable");
	const reader = response.body.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.length;
		if (size > 256 * 1024) {
			await reader.cancel();
			throw Error("Oversized logo resource");
		}
		chunks.push(value);
	}
	return Buffer.concat(chunks).toString("utf8");
}

async function rasterize(svg: string) {
	// Accept vector shapes and internal references only. Never pass external images to the renderer.
	if (!/^\s*<svg\b/i.test(svg) || /<!|<(?:[\w-]+:)?(?:image|script|foreignObject)\b|href\s*=\s*["'](?!#)/i.test(svg))
		throw Error("Invalid logo");
	const { Resvg, renderAsync } = await import("@resvg/resvg-js");
	const font = { loadSystemFonts: false };
	const { width, height } = new Resvg(svg, { font });
	if (!(width > 0 && height > 0)) throw Error("Invalid logo dimensions");
	return (await renderAsync(svg, { font, fitTo: { mode: width >= height ? "width" : "height", value: 192 } })).asPng();
}

export function createStoryLogos(dir: string) {
	const file = path.join(dir, "catalog.json");
	let catalog: Promise<Set<string>> | undefined;
	let expires = 0;
	const pending = new Map<string, Promise<Buffer>>();
	async function save(target: string, data: string | Buffer) {
		await mkdir(dir, { recursive: true });
		const temp = target + "." + randomUUID();
		await writeFile(temp, data);
		await rename(temp, target);
	}
	async function index() {
		const parse = (raw: string) => {
			const { uncategorized } = JSON.parse(raw);
			if (
				!Array.isArray(uncategorized) ||
				!uncategorized.length ||
				!uncategorized.every((id) => typeof id === "string" && validId.test(id))
			)
				throw Error("Invalid catalog");
			return new Set<string>(uncategorized);
		};
		let cached: Set<string> | undefined;
		try {
			cached = parse(await readFile(file, "utf8"));
			const freshUntil = (await stat(file)).mtimeMs + 86400000;
			if (freshUntil > Date.now()) {
				expires = freshUntil;
				return cached;
			}
		} catch {
			/* No usable disk index yet. */
		}
		try {
			const raw = await download(origin + "/collection?prefix=logos", "application/json");
			const ids = parse(raw);
			await save(file, raw).catch(() => {});
			expires = Date.now() + 86400000;
			return ids;
		} catch {
			expires = Date.now() + 60000;
			return cached ?? new Set<string>();
		}
	}
	async function load(id: string) {
		const target = path.join(dir, id + ".png");
		try {
			return await readFile(target);
		} catch {
			/* First use. */
		}
		const png = await rasterize(await download(origin + "/logos/" + id + ".svg", "image/svg+xml"));
		await save(target, png).catch(() => {});
		return png;
	}
	return async (label: string) => {
		if (!label || label.length > 64) return;
		if (!catalog || Date.now() >= expires) {
			expires = Infinity;
			catalog = index();
		}
		const id = match(label, await catalog);
		if (!id) return;
		if (!pending.has(id))
			pending.set(
				id,
				load(id).finally(() => pending.delete(id)),
			);
		return pending.get(id);
	};
}
export const storyLogo = createStoryLogos(path.join(PATHS.data, "story-logos"));
