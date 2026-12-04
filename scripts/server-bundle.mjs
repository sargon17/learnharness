/**
 * The server bundle and its runtime dependencies. This file replaces the
 * Next.js `serverExternalPackages` + `outputFileTracingIncludes/Excludes`
 * configuration: instead of a tracer guessing which files matter, esbuild
 * bundles what is pure JavaScript and everything else stays an explicit
 * external whose WHOLE dependency closure is copied (package.json
 * `dependencies` + installed `optionalDependencies`, recursively).
 *
 * Copying packages whole is what covers the files a tracer could not see:
 * pi-ai's provider catalog and OAuth flows (JSON data and variable imports),
 * pdfjs-dist's legacy build, fake worker and standard_fonts, @puppeteer/browsers'
 * browser-data modules, the per-platform @napi-rs/canvas and @resvg/resvg-js
 * binaries (optional dependencies; npm installs only the current platform's),
 * photon's colocated WASM, and gcp-metadata/json-bigint/bignumber.js behind
 * google-auth-library. smoke-provider-runtime.mjs, smoke-image-runtime.mjs and
 * smoke-server.mjs prove it against the staged payload.
 */
import * as fs from "node:fs";
import * as path from "node:path";

/** Left unbundled. Each entry's reason is a runtime fact, not a preference. */
export const EXTERNAL_PACKAGES = [
	"@earendil-works/pi-ai", // runtime-loaded provider code and catalog data; lazy OAuth flows
	"@earendil-works/pi-agent-core",
	"pdfjs-dist", // loads its fake worker and standard_fonts by runtime-resolved paths
	"@napi-rs/canvas", // native binding
	"@silvia-odwyer/photon-node", // CJS loads its adjacent WASM from disk; also imported by the unbundled image workers
	"@resvg/resvg-js", // native binding
	"puppeteer-core", // dynamic import; loads @puppeteer/browsers browser-data modules by variable path
	"undici", // safe-fetch uses its connector internals
	"linkedom",
];

/** Packages the payload needs even if the bundle does not import them by name. */
export const RUNTIME_PACKAGES = [...EXTERNAL_PACKAGES];

/** The package name a bare import specifier belongs to. */
export function packageName(specifier) {
	const parts = specifier.split("/");
	return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

/** Bundle src/http/server.ts. Returns the bare packages left as imports. */
export async function bundleServer({ root, outfile }) {
	const { build } = await import("esbuild");
	const result = await build({
		entryPoints: [path.join(root, "src", "http", "server.ts")],
		outfile,
		bundle: true,
		platform: "node",
		format: "esm",
		target: "node22",
		external: EXTERNAL_PACKAGES,
		metafile: true,
		logLevel: "warning",
		tsconfig: path.join(root, "tsconfig.json"),
		// Bundled CommonJS dependencies still call require() / read __dirname.
		banner: { js: [
			'import { createRequire as __lhCreateRequire } from "node:module";',
			'import { fileURLToPath as __lhFileURLToPath } from "node:url";',
			'import { dirname as __lhDirname } from "node:path";',
			"const require = __lhCreateRequire(import.meta.url);",
			"const __filename = __lhFileURLToPath(import.meta.url);",
			"const __dirname = __lhDirname(__filename);",
		].join("\n") },
	});
	const externals = new Set();
	for (const output of Object.values(result.metafile.outputs)) {
		for (const imported of output.imports) {
			if (imported.external && !imported.path.startsWith("node:")) externals.add(packageName(imported.path));
		}
	}
	return { externals: [...externals].sort() };
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Node's lookup: the nearest node_modules/<name> walking up from `fromDir`. */
function locate(name, fromDir) {
	for (let dir = fromDir; ; dir = path.dirname(dir)) {
		const candidate = path.join(dir, "node_modules", name);
		if (fs.existsSync(path.join(candidate, "package.json"))) return fs.realpathSync(candidate);
		if (path.dirname(dir) === dir) return undefined;
	}
}

/**
 * The installed dependency closure of `names`, resolved from `root`.
 * `dependencies` must resolve (a missing one is a broken install);
 * `optionalDependencies` are followed only when installed (other platforms'
 * native binaries are not).
 * @returns {{ name: string, version: string, dir: string }[]}
 */
export function runtimeClosure(root, names) {
	const seen = new Map();
	const visit = (name, fromDir, optional, via) => {
		const dir = locate(name, fromDir);
		if (!dir) {
			if (optional) return;
			throw new Error(`Runtime dependency ${name} (required by ${via}) is not installed. Run npm ci.`);
		}
		if (seen.has(dir)) return;
		const pkg = readJson(path.join(dir, "package.json"));
		seen.set(dir, { name: pkg.name ?? name, version: pkg.version, dir });
		for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, dir, false, name);
		for (const dep of Object.keys(pkg.optionalDependencies ?? {})) visit(dep, dir, true, name);
	};
	for (const name of names) visit(name, root, false, "the server bundle");
	return [...seen.values()].sort((a, b) => a.dir.localeCompare(b.dir));
}

/** Files that never matter at run time. */
export function stagedFileFilter(name) {
	return !/\.(map|d\.ts|d\.mts|d\.cts)$/.test(name) && name !== ".bin";
}

/** Copy the closure into standalone/node_modules, keeping each package's own nested node_modules. */
export function copyRuntimeModules({ root, standalone, packages }) {
	const closure = runtimeClosure(root, packages);
	if (closure.length === 0) return closure;
	const modules = fs.realpathSync(path.join(root, "node_modules"));
	const roots = closure.filter((entry) => {
		const relative = path.relative(modules, entry.dir).split(path.sep);
		return relative[0] !== ".." && relative.length === (relative[0].startsWith("@") ? 2 : 1);
	});
	for (const entry of closure) {
		if (roots.includes(entry)) continue;
		// Nested packages ride along with the package whose node_modules holds them.
		if (!roots.some((top) => entry.dir.startsWith(top.dir + path.sep))) throw new Error(`Cannot place ${entry.name}@${entry.version} (${entry.dir}) under a top-level package.`);
	}
	const copyDir = (from, to) => {
		fs.mkdirSync(to, { recursive: true });
		for (const item of fs.readdirSync(from, { withFileTypes: true })) {
			if (!stagedFileFilter(item.name)) continue;
			const source = path.join(from, item.name), target = path.join(to, item.name);
			if (item.isDirectory()) copyDir(source, target);
			else if (item.isFile()) fs.copyFileSync(source, target);
			else throw new Error(`Refusing non-file in a runtime package: ${source}`);
		}
	};
	for (const entry of roots) copyDir(entry.dir, path.join(standalone, "node_modules", path.relative(modules, entry.dir)));
	return closure;
}
