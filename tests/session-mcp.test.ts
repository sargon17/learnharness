import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai";
import { serve } from "@hono/node-server";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";

test("session MCP over stdio uses the isolated web routes", { timeout: 30_000 }, async (t) => {
	const scratch = mkdtempSync(join(tmpdir(), "lh-session-mcp-"));
	const env = process.env;
	process.env = {
		NODE_ENV: "test",
		HOME: scratch,
		LH_DATA_DIR: join(scratch, "data"),
		LH_AUTH_FILE: join(scratch, "auth.json"),
	};
	t.after(() => {
		process.env = env;
		rmSync(scratch, { recursive: true, force: true });
	});

	const { createApp } = await import("../src/http/app.ts");
	const { piModels } = await import("../src/agent/models.ts");
	const { writeSettings } = await import("../src/store/settings.ts");
	const app = createApp();
	let redirect = false;
	const requests: URL[] = [];
	const server = serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(request) {
			const url = new URL(request.url);
			requests.push(url);
			if (redirect && url.pathname === "/api/chats") return Response.redirect(new URL("/redirect-target", url), 307);
			return app.fetch(request);
		},
	});
	t.after(() => { server.close(); });
	await once(server, "listening");
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	const { port } = address;
	const base = `http://127.0.0.1:${port}`;
	const transport = new StdioClientTransport({
		command: process.execPath,
		args: [resolve(import.meta.dirname, "../scripts/learnharness-mcp.mjs")],
		env: { LH_MCP_PORT: String(port) },
	});
	const client = new Client({ name: "session-integration", version: "1.0.0" });
	t.after(() => client.close());
	await client.connect(transport);

	async function call(name: string, args: Record<string, unknown> = {}) {
		return client.callTool({ name, arguments: args }, CallToolResultSchema, { timeout: 7_000 });
	}
	async function ok(name: string, args?: Record<string, unknown>) {
		const result = await call(name, args);
		assert.ok(!result.isError, JSON.stringify(result));
		assert.ok(result.structuredContent);
		return result.structuredContent as Record<string, unknown>;
	}
	async function refused(name: string, args: Record<string, unknown>, status: number, error: RegExp) {
		const result = await call(name, args);
		assert.equal(result.isError, true);
		const detail = result.structuredContent as Record<string, unknown> | undefined;
		assert.equal(detail?.status, status, JSON.stringify(result));
		assert.match(String(detail?.error), error);
		return detail;
	}
	async function readWeb(id: string) {
		const response = await fetch(`${base}/api/chats/${id}`, { signal: AbortSignal.timeout(3_000) });
		assert.equal(response.status, 200);
		return response.json();
	}

	assert.deepEqual((await client.listTools()).tools.map(({ name }) => name).sort(), [
		"create_session", "list_sessions", "read_session", "rename_session", "send_message", "steer_session",
	]);
	assert.deepEqual(await ok("list_sessions"), { sessions: [] });
	const learn = await ok("create_session");
	assert.equal(learn.kind, "learn");
	assert.equal(typeof learn.id, "string");
	assert.equal((await readWeb(String(learn.id))).title, learn.title);
	const missing = "00000000-0000-4000-8000-000000000000";
	await refused("read_session", { id: missing }, 404, /^Unknown chat$/);
	const beforeInvalid = requests.length;
	for (const [name, args] of [
		["create_session", { kind: "side" }],
		["read_session", { id: "../settings" }],
		["send_message", { id: learn.id, text: " " }],
		["rename_session", { id: learn.id, title: "" }],
	] as const) {
		assert.equal((await call(name, args)).isError, true, name);
	}
	assert.equal(requests.length, beforeInvalid, "invalid input must not reach the web API");
	const unconfigured = await refused("send_message", { id: learn.id, text: "No model yet" }, 503, /model/i);
	assert.equal(unconfigured?.code, "models_not_configured");
	assert.deepEqual((await readWeb(String(learn.id))).messages, []);

	const faux = fauxProvider();
	piModels().setProvider(faux.provider);
	const model = faux.getModel();
	writeSettings({ models: { strong: { model: { provider: model.provider, id: model.id } } } });
	const session = await ok("create_session", { title: "MCP practice", kind: "practice" });
	assert.equal(session.title, "MCP practice");
	assert.equal(session.kind, "practice");
	assert.equal(typeof session.id, "string");
	const id = String(session.id);
	assert.deepEqual(await ok("rename_session", { id, title: "  Renamed practice  " }), { id, title: "Renamed practice" });
	assert.equal((await readWeb(id)).title, "Renamed practice");
	async function listSessions() {
		const { sessions } = await ok("list_sessions");
		assert.ok(Array.isArray(sessions));
		return sessions;
	}
	assert.deepEqual((await listSessions()).map(({ id }) => id).sort(), [id, learn.id].sort());
	await refused("steer_session", { id, text: "Too early" }, 409, /no live turn/i);

	const begun = Promise.withResolvers<void>();
	const gate = Promise.withResolvers<void>();
	const initial = "Explain an orbit";
	const steer = "Use an elliptical orbit";
	const final = "An elliptical orbit changes speed along its path.";
	faux.setResponses([
		async () => {
			begun.resolve();
			await gate.promise;
			return fauxAssistantMessage("Consider an orbit.");
		},
		(context) => {
			assert.ok(JSON.stringify(context.messages).includes(steer));
			return fauxAssistantMessage(final);
		},
	]);

	try {
		assert.deepEqual(await ok("send_message", { id, text: initial }), { id, accepted: true });
		await Promise.race([begun.promise, delay(3_000, undefined, { ref: false }).then(() => assert.fail("faux provider never started"))]);
		assert.equal((await readWeb(id)).turnInFlight, true);
		assert.equal((await listSessions()).find((session) => session.id === id)?.busy, true);
		await refused("send_message", { id, text: "Concurrent send" }, 409, /already running/i);
		assert.deepEqual(await ok("steer_session", { id, text: steer }), { id, ok: true });
	} finally {
		gate.resolve();
	}

	let record = await readWeb(id);
	const deadline = Date.now() + 5_000;
	while (record.turnInFlight) {
		assert.ok(Date.now() < deadline, "turn did not settle");
		await delay(25);
		record = await readWeb(id);
	}
	assert.ok(!record.turnError, JSON.stringify(record.turnError));
	assert.equal(faux.getPendingResponseCount(), 0);
	const persisted = JSON.stringify(record.messages);
	for (const line of [initial, steer, final]) assert.equal(persisted.split(line).length, 2, line);
	assert.ok(!persisted.includes("Concurrent send"));
	const result = await ok("read_session", { id });
	assert.equal(result.title, "Renamed practice");
	assert.equal(result.busy, false);
	assert.equal((await listSessions()).find((session) => session.id === id)?.busy, false);
	for (const line of [initial, steer, final]) assert.ok(String(result.markdown).includes(line), line);
	await refused("steer_session", { id, text: "Too late" }, 409, /no live turn/i);

	redirect = true;
	assert.equal((await call("list_sessions")).isError, true);
	assert.ok(!requests.some(({ pathname }) => pathname === "/redirect-target"));
	assert.ok(requests.every(({ hostname, port: targetPort }) => hostname === "127.0.0.1" && targetPort === String(port)));
});
