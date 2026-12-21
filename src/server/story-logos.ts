import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { PATHS } from "../../config.ts";

const origin = "https://cdn.jsdelivr.net/npm";
const day = 86400000;
const aliases = new Map(
	Object.entries({
		reactjs: "react",
		vue: "vuejs",
		node: "nodejs",
		postgres: "postgresql",
		js: "javascript",
		ts: "typescript",
		k8s: "kubernetes",
		golang: "go",
		mongo: "mongodb",
		py: "python",
		aws: "amazonwebservices",
		kafka: "apachekafka",
		gemini: "googlegemini",
		bash: "gnubash",
		"c#": "csharp",
	}),
);
const keyOf = (label: string) => label.trim().toLowerCase().replace(/\.js$/, "js").replace(/\s+/g, "");
type Source = "simple-icons" | "devicon";

// Index published names locally. Only a validated catalog ID can become a URL or file name.
function parseIndex(source: Source, raw: string) {
	const entries = JSON.parse(raw);
	if (!Array.isArray(entries)) throw Error("Invalid logo catalog");
	const ids = new Map<string, string>();
	for (const entry of entries) {
		const simple = source === "simple-icons";
		if (!simple && !entry.versions?.svg?.includes("plain")) continue;
		const id = simple ? entry.slug : entry.name;
		if (typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,80}$/.test(id)) continue;
		ids.set(id, id);
		if (simple && typeof entry.title === "string") ids.set(keyOf(entry.title), id);
	}
	if (!ids.size) throw Error("Empty logo catalog");
	return ids;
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
		if (size > (type === "application/json" ? 1024 * 1024 : 256 * 1024)) {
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

function collection(root: string, source: Source) {
	const dir = path.join(root, source);
	const base = origin + "/" + source + "@latest";
	const catalogUrl = base + (source === "simple-icons" ? "/data/simple-icons.json" : "/devicon.json");
	const file = path.join(dir, "catalog.json");
	let catalog: Promise<Map<string, string>> | undefined;
	let expires = 0;
	const pending = new Map<string, Promise<Buffer | undefined>>();
	async function save(target: string, data: string | Buffer) {
		await mkdir(dir, { recursive: true });
		const temp = target + "." + randomUUID();
		await writeFile(temp, data);
		await rename(temp, target);
	}
	async function index() {
		let cached: Map<string, string> | undefined;
		try {
			cached = parseIndex(source, await readFile(file, "utf8"));
			const freshUntil = (await stat(file)).mtimeMs + day;
			if (freshUntil > Date.now()) {
				expires = freshUntil;
				return cached;
			}
		} catch {
			/* No usable disk index yet. */
		}
		try {
			const raw = await download(catalogUrl, "application/json");
			const ids = parseIndex(source, raw);
			await save(file, raw).catch(() => {});
			expires = Date.now() + day;
			return ids;
		} catch {
			expires = Date.now() + 60000;
			return cached ?? new Map<string, string>();
		}
	}
	async function load(id: string) {
		const target = path.join(dir, id + ".png");
		const cached = await readFile(target).catch(() => undefined);
		if (cached && (await stat(target)).mtimeMs + 7 * day > Date.now()) return cached;
		const asset = source === "simple-icons" ? id + ".svg" : id + "/" + id + "-plain.svg";
		try {
			const png = await rasterize(await download(base + "/icons/" + asset, "image/svg+xml"));
			await save(target, png).catch(() => {});
			return png;
		} catch {
			return cached;
		}
	}
	return async (label: string) => {
		if (!label || label.length > 64) return;
		if (!catalog || Date.now() >= expires) {
			expires = Infinity;
			catalog = index();
		}
		const ids = await catalog;
		const key = keyOf(label);
		const id = ids.get(key) ?? ids.get(aliases.get(key) ?? "");
		if (!id) return;
		if (!pending.has(id))
			pending.set(
				id,
				load(id).finally(() => pending.delete(id)),
			);
		return pending.get(id);
	};
}
export function createStoryLogos(dir: string) {
	const simple = collection(dir, "simple-icons");
	const plain = collection(dir, "devicon");
	return async (label: string) => (await simple(label)) ?? plain(label);
}

export const storyLogo = createStoryLogos(path.join(PATHS.data, "story-logos"));
