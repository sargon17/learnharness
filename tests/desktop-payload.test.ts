/** Run the real payload builder (scripts/build-server.mjs) in throwaway repository fixtures. */
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { describe, it } from "node:test";
import { buildServer, PayloadRefusal } from "../scripts/build-server.mjs";

const STANDALONE = path.join("dist-server", "standalone");
const PROMPT = path.join("src", "agent", "system-prompt.md");

interface Fixture {
	root: string;
	write: (relative: string, content?: string) => void;
	/** A package in the fixture's node_modules. */
	pkg: (name: string, manifest?: Record<string, unknown>, files?: string[]) => void;
	run: (options?: { externals?: string[] }) => Promise<{ status: number; stdout: string; stderr: string }>;
}

async function withPayload(test: (fixture: Fixture) => Promise<void> | void) {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "lh-payload-test-"));
	const write = (relative: string, content = "fixture") => {
		const target = path.join(root, relative);
		fs.mkdirSync(path.dirname(target), { recursive: true });
		fs.writeFileSync(target, content);
	};
	const pkg: Fixture["pkg"] = (name, manifest = {}, files = ["index.js"]) => {
		write(path.join("node_modules", name, "package.json"), JSON.stringify({ name, version: "1.0.0", ...manifest }));
		for (const file of files) write(path.join("node_modules", name, file));
	};
	try {
		write("package.json", JSON.stringify({ version: "0.4.1" }));
		write("LICENSE", "AGPL-3.0-only fixture");
		write(path.join("dist-client", "index.html"), "<!doctype html><html><head></head></html>");
		write(path.join("dist-client", "asset.txt"));
		write(PROMPT);
		for (const prompt of ["teacher/20-teaching.md", "teacher/05-method.md", "side-chat/00-base.md", "side-chat/90-style.md"]) write(path.join("src", "agent", "prompts", ...prompt.split("/")));
		write(path.join("src", "agent", "prompts", "teacher", "notes.txt"), "not a prompt");
		for (const worker of ["resize-worker.mjs", "learner-image-worker.mjs", "photon.mjs", "LICENSE"]) write(path.join("src", "agent", "image-processing", worker));
		write(path.join("src", "agent", "image-processing", "mime.d.mts"), "declaration");
		await test({ root, write, pkg, run: async ({ externals = [] } = {}) => {
			const logs: string[] = [];
			const log = console.log; console.log = (...args: unknown[]) => { logs.push(args.join(" ")); };
			try {
				await buildServer({ root, bundle: (standalone: string) => {
					for (const entry of ["server.mjs", "shell.mjs"]) fs.writeFileSync(path.join(standalone, entry), "// fixture");
					return { externals };
				} });
				return { status: 0, stdout: logs.join("\n"), stderr: "" };
			} catch (error) {
				if (!(error instanceof PayloadRefusal)) throw error;
				return { status: 1, stdout: logs.join("\n"), stderr: error.message };
			} finally { console.log = log; }
		} });
	} finally {
		fs.rmSync(root, { recursive: true, force: true });
	}
}

describe("desktop standalone payload", () => {
	it("assembles only the allow-list: repo plugins, installers, dev Electron and data never ride along", () => withPayload(async ({ root, write, run }) => {
		for (const extra of [path.join("dist", "old.app", "nested.dmg"), path.join("node_modules", "electron", "dist", "electron.exe"), path.join("plugins", "rich-code-blocks", "tests", "browser.mjs"), path.join("data", "chats", "private.json"), "auth.json", ".env.local"]) write(extra);
		const result = await run();
		assert.equal(result.status, 0, result.stderr);
		const out = path.join(root, STANDALONE);
		assert.deepEqual(fs.readdirSync(out).sort(), ["dist-client", "node_modules", "server.mjs", "shell.mjs", "src"].filter(name => name !== "node_modules" || fs.existsSync(path.join(out, name))));
		assert.equal(fs.readFileSync(path.join(out, "dist-client", "asset.txt"), "utf8"), "fixture");
		// Only prompt Markdown and the unbundled worker modules under src/agent.
		assert.deepEqual(fs.readdirSync(path.join(out, "src", "agent", "prompts", "teacher")).sort(), ["05-method.md", "20-teaching.md"]);
		assert.deepEqual(fs.readdirSync(path.join(out, "src", "agent", "image-processing")).sort(), ["LICENSE", "learner-image-worker.mjs", "photon.mjs", "resize-worker.mjs"]);
		for (const kept of [path.join("dist", "old.app", "nested.dmg"), path.join("node_modules", "electron", "dist", "electron.exe"), path.join("plugins", "rich-code-blocks", "tests", "browser.mjs"), path.join("data", "chats", "private.json"), "auth.json"]) assert.ok(fs.existsSync(path.join(root, kept)), `${kept}: the source tree is never modified`);
	}));

	it("copies the dependency closure of the bundle's externals: nested packages, current-platform optional binaries, no declarations or maps", () => withPayload(async ({ root, pkg, write, run }) => {
		pkg("@scope/engine", { dependencies: { shared: "1" }, optionalDependencies: { "@scope/engine-here": "1", "@scope/engine-elsewhere": "1" } }, ["dist/index.js", "dist/index.d.ts", "dist/index.js.map", "dist/providers/data/models.json"]);
		pkg("@scope/engine-here", {}, ["engine.node"]);
		pkg("shared", { dependencies: { "only-nested": "1" } }, ["lib.js"]);
		// A different major of a transitive dependency, nested under the package that needs it.
		write(path.join("node_modules", "shared", "node_modules", "only-nested", "package.json"), JSON.stringify({ name: "only-nested", version: "2.0.0" }));
		write(path.join("node_modules", "shared", "node_modules", "only-nested", "index.js"));
		pkg("not-a-dependency");
		const result = await run({ externals: ["@scope/engine"] });
		assert.equal(result.status, 0, result.stderr);
		const modules = path.join(root, STANDALONE, "node_modules");
		for (const file of ["@scope/engine/dist/index.js", "@scope/engine/dist/providers/data/models.json", "@scope/engine-here/engine.node", "shared/lib.js", "shared/node_modules/only-nested/index.js"]) assert.ok(fs.existsSync(path.join(modules, file)), file);
		for (const file of ["@scope/engine/dist/index.d.ts", "@scope/engine/dist/index.js.map", "@scope/engine-elsewhere", "not-a-dependency", "only-nested"]) assert.equal(fs.existsSync(path.join(modules, file)), false, file);
	}));

	it("refuses a missing required dependency of an external, naming who needs it", () => withPayload(async ({ pkg, run }) => {
		pkg("engine", { dependencies: { "absent-dependency": "1" } });
		const result = await run({ externals: ["engine"] });
		assert.equal(result.status, 1);
		assert.match(result.stderr, /absent-dependency.*required by engine.*not installed/);
	}));

	it("refuses a symlink inside a runtime package, which Windows installers copy as a directory", () => withPayload(async ({ root, pkg, run }) => {
		pkg("engine");
		fs.symlinkSync(path.join(root, "node_modules", "engine", "index.js"), path.join(root, "node_modules", "engine", "linked.js"));
		const result = await run({ externals: ["engine"] });
		assert.equal(result.status, 1);
		assert.match(result.stderr, /Refusing non-file in a runtime package.*linked\.js/);
	}));

	it("accepts a clean payload and is idempotent", () => withPayload(async ({ run }) => {
		for (let i = 0; i < 2; i++) {
			const result = await run();
			assert.equal(result.status, 0, String(result.stderr));
			assert.match(String(result.stdout), /server payload ready/);
		}
	}));

	it("still refuses leaked developer data or keys in any copied tree", async () => {
		for (const leaked of ["data/chat.json", "auth.json", ".env", ".env.local", "chatgpt-credentials.json", "github-copilot-credentials.json.fixture.tmp", "xai-credentials.json"]) {
			await withPayload(async ({ write, run }) => {
				write(path.join("dist-client", leaked));
				const result = await run();
				assert.equal(result.status, 1, leaked);
				assert.match(String(result.stderr), /REFUSING/);
			});
		}
	});

	it("allows vendor packages their own data/ and .env.example files", () => withPayload(async ({ root, pkg, write, run }) => {
		pkg("engine", {}, ["dist/providers/data/models.json", ".env.example"]);
		const result = await run({ externals: ["engine"] });
		assert.equal(result.status, 0, result.stderr);
		assert.ok(fs.existsSync(path.join(root, STANDALONE, "node_modules", "engine", "dist", "providers", "data", "models.json")));
		void write;
	}));

	it("refuses a missing client build", () => withPayload(async ({ root, run }) => {
		fs.rmSync(path.join(root, "dist-client"), { recursive: true });
		const result = await run();
		assert.equal(result.status, 1);
		assert.match(String(result.stderr), /dist-client\/index\.html missing/);
	}));

	it("refuses missing runtime prompt assets, including the side brevity fragment", async () => {
		for (const asset of [PROMPT, path.join("src", "agent", "prompts", "side-chat", "90-style.md")]) await withPayload(async ({ root, run }) => {
			fs.rmSync(path.join(root, asset));
			const result = await run();
			assert.equal(result.status, 1);
			assert.match(String(result.stderr), /runtime asset missing from the payload/);
		});
	});
});
