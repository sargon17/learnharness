import { spawn } from "node:child_process";
import { mkdir, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import type { Usage } from "@earendil-works/pi-ai";
import { externalCliEnv } from "../core/auth-env.ts";

interface StoryRequest {
	binary: string;
	cwd: string;
	instructions: string;
	input: string;
	effort: string;
	signal?: AbortSignal;
	usage: Usage;
	onText: (delta: string) => void;
}

/** One private stdio server per story. app-server lacks exec's --ignore-user-config.
 * Only the CLI's existing file login is linked into the temporary home. */
export async function streamCodexStory(request: StoryRequest) {
	const { binary, cwd, signal, usage, onText } = request;
	const env = externalCliEnv();
	const home = join(cwd, ".codex");
	await mkdir(home, { mode: 0o700 });
	await symlink(resolve(env.CODEX_HOME || join(homedir(), ".codex"), "auth.json"), join(home, "auth.json"));
	signal?.throwIfAborted();
	const child = spawn(
		binary,
		[
			"app-server",
			"--stdio",
			"--disable",
			"shell_tool",
			"--disable",
			"plugins",
			"--disable",
			"hooks",
			"--disable",
			"apps",
			"--disable",
			"multi_agent",
			"-c",
			'web_search="disabled"',
			"-c",
			"project_doc_max_bytes=0",
		],
		{
			cwd,
			env: { ...env, CODEX_HOME: home },
			stdio: ["pipe", "pipe", "ignore"],
			killSignal: "SIGKILL",
			timeout: 300000,
		},
	);
	const lines = createInterface({ input: child.stdout });
	const send = (method: string, params: object, id?: number) => child.stdin.write(JSON.stringify({ method, params, id }) + "\n");
	const closed = new Promise<void>((done) => child.once("close", () => done()));
	child.on("error", () => lines.close());
	child.stdin.on("error", () => lines.close());
	const abort = () => lines.close();
	signal?.addEventListener("abort", abort, { once: true });
	const commentary = new Set<string>();
	let text = "";
	let itemId: string | undefined;
	try {
		signal?.throwIfAborted();
		send("initialize", { clientInfo: { name: "learnharness", version: "1" } }, 1);
		for await (const line of lines) {
			signal?.throwIfAborted();
			const { id, method, params, result, error } = JSON.parse(line);
			if (error || (method && id != null)) throw Error("Codex refused the story request or requested a tool.");
			if (id === 1) {
				send("initialized", {});
				send(
					"thread/start",
					{ cwd, ephemeral: true, sandbox: "read-only", approvalPolicy: "never", baseInstructions: request.instructions },
					2,
				);
			} else if (id === 2) {
				send(
					"turn/start",
					{ threadId: result.thread.id, effort: request.effort, input: [{ type: "text", text: request.input, text_elements: [] }] },
					3,
				);
			} else if (method === "item/started" && params.item.type === "agentMessage" && params.item.phase === "commentary") {
				commentary.add(params.item.id);
			} else if (method === "item/agentMessage/delta") {
				if (commentary.has(params.itemId)) continue;
				if (itemId && itemId !== params.itemId) throw Error("Codex restarted the story.");
				itemId = params.itemId;
				text += params.delta;
				if (text.length > 8 * 1024 * 1024) throw Error("Codex story is too long.");
				onText(params.delta);
			} else if (method === "item/completed" && params.item.type === "agentMessage") {
				if (commentary.delete(params.item.id)) continue;
				const final = params.item.text;
				if (final.length > 8 * 1024 * 1024) throw Error("Codex story is too long.");
				if (!final.startsWith(text)) throw Error("Codex changed the streamed story.");
				if (final.length > text.length) onText(final.slice(text.length));
				text = final;
			} else if (method === "thread/tokenUsage/updated") {
				const u = params.tokenUsage.total;
				usage.cacheRead = u.cachedInputTokens;
				usage.input = u.inputTokens - usage.cacheRead;
				usage.output = u.outputTokens;
				usage.totalTokens = u.totalTokens;
			} else if (method === "turn/completed") {
				if (params.turn.status !== "completed" || !text.trim()) throw Error("Codex did not complete the story.");
				return;
			}
		}
		throw Error("Codex stopped before the story finished.");
	} finally {
		signal?.removeEventListener("abort", abort);
		child.stdin.end();
		child.kill();
		const force = setTimeout(() => child.kill("SIGKILL"), 2000);
		await closed;
		clearTimeout(force);
	}
}
