#!/usr/bin/env node
/**
 * Parity check: boot the Next standalone server and the Hono server on two
 * ports with two fresh temp data dirs, call side-effect-free endpoints on both
 * and compare status + JSON body shape. Also exercises /api/events (SSE) on
 * Hono and the desktop/browser access gates.
 *
 *   npm run build && node scripts/build-server.mjs
 *   node scripts/parity-hono-next.mjs            # Hono via tsx
 *   node scripts/parity-hono-next.mjs --bundle   # Hono via esbuild bundle
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const BUNDLE = process.argv.includes("--bundle");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lh-parity-"));
const children = [];
const free = () => new Promise((res) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });

function start(kind, port, extraEnv = {}) {
	const dir = path.join(tmp, kind);
	fs.mkdirSync(path.join(dir, "data"), { recursive: true });
	const env = { ...process.env, NODE_ENV: "production", PORT: String(port), HOSTNAME: "127.0.0.1", LH_DATA_DIR: path.join(dir, "data"), LH_AUTH_FILE: path.join(dir, "auth.json"), ...extraEnv };
	delete env.LH_DESKTOP_SERVER; delete env.LH_DESKTOP_API_SECRET;
	Object.assign(env, extraEnv);
	let cmd, args, cwd;
	if (kind === "next") { cmd = process.execPath; args = [path.join(ROOT, ".next/standalone/server.js")]; cwd = path.join(ROOT, ".next/standalone"); }
	else if (BUNDLE) { cmd = process.execPath; args = [path.join(tmp, "hono-server.mjs")]; cwd = ROOT; }
	else { cmd = path.join(ROOT, "node_modules/.bin/tsx"); args = [path.join(ROOT, "src/http/server.ts")]; cwd = ROOT; }
	const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
	child.log = "";
	child.stdout.on("data", (b) => (child.log += b)); child.stderr.on("data", (b) => (child.log += b));
	children.push(child);
	return child;
}
const stop = () => { for (const c of children) try { c.kill("SIGKILL"); } catch {} };
process.on("exit", () => { stop(); fs.rmSync(tmp, { recursive: true, force: true }); });
process.on("SIGINT", () => process.exit(130));

async function until(url) {
	for (let i = 0; i < 200; i++) { try { const r = await fetch(url); await r.arrayBuffer(); return; } catch { await new Promise((r) => setTimeout(r, 100)); } }
	throw new Error("never answered " + url);
}
const shape = (v) => v === null ? "null" : Array.isArray(v) ? [v.length ? shape(v[0]) : "empty"] : typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1).map(([k, x]) => [k, shape(x)])) : typeof v;
async function call(base, method, p, headers = {}) {
	const r = await fetch(base + p, { method, headers, redirect: "manual" });
	const text = await r.text();
	let body; try { body = JSON.parse(text); } catch { body = undefined; }
	return { status: r.status, ctype: (r.headers.get("content-type") ?? "").split(";")[0], shape: body === undefined ? `text(${text.length ? "non-empty" : "empty"})` : shape(body), body };
}

const CASES = [
	"/api/activity", "/api/chats", "/api/chats/nope", "/api/chats/nope/stream", "/api/chats/nope/markdown",
	"/api/chats/nope/side-chats", "/api/chats/nope/side-chats/t1", "/api/chats/nope/images/s1",
	"/api/claude-code", "/api/custom-provider", "/api/graph", "/api/graph/costs", "/api/graph/positions",
	"/api/graph/render-settings", "/api/graph/sources", "/api/graph/status", "/api/jobs", "/api/keys",
	"/api/models", "/api/plugins", "/api/plugins/nope", "/api/plugins/nope/assets/a/b.js",
	"/api/search?q=test", "/api/settings", "/api/settings/prompts", "/api/settings/agent", "/api/settings/nope",
	"/api/settings/prompts/a/b", "/api/subscriptions", "/api/themes", "/api/themes/nope", "/api/stt/token",
	["POST", "/api/graph"], ["DELETE", "/api/models"], ["PUT", "/api/graph/nodes/nope"], ["OPTIONS", "/api/graph"],
	["POST", "/api/chats/nope/steer"], ["POST", "/api/settings/nope"], ["PUT", "/api/settings/prompts"], ["POST", "/api/activity/abort"],
];

const [nextPort, honoPort] = [await free(), await free()];
if (BUNDLE) {
	const { build } = await import("esbuild");
	await build({
		entryPoints: [path.join(ROOT, "src/http/server.ts")], outfile: path.join(tmp, "hono-server.mjs"), bundle: true, platform: "node", format: "esm", target: "node22",
		external: ["@earendil-works/pi-ai", "@earendil-works/pi-agent-core", "pdfjs-dist", "@napi-rs/canvas", "@silvia-odwyer/photon-node", "@resvg/resvg-js", "puppeteer-core", "@earendil-works/*", "undici", "linkedom"],
		banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" }, logLevel: "error",
		absWorkingDir: ROOT, outExtension: {}, sourcemap: false,
	});
	// resolve externals from the repo
	fs.symlinkSync(path.join(ROOT, "node_modules"), path.join(tmp, "node_modules"));
}
const next = start("next", nextPort), hono = start("hono", honoPort);
try {
	await Promise.all([until(`http://127.0.0.1:${nextPort}/api/graph`), until(`http://127.0.0.1:${honoPort}/api/graph`)]);
} catch (e) { console.error(e.message, "\nNEXT:", next.log, "\nHONO:", hono.log); process.exit(1); }
const N = `http://127.0.0.1:${nextPort}`, H = `http://127.0.0.1:${honoPort}`;

let mismatches = 0;
console.log("| request | Next | Hono | body shape | note |\n|---|---|---|---|---|");
for (const c of CASES) {
	const [method, p] = Array.isArray(c) ? c : ["GET", c];
	const [a, b] = [await call(N, method, p), await call(H, method, p)];
	const sameShape = JSON.stringify(a.shape) === JSON.stringify(b.shape);
	const sameBody = JSON.stringify(a.body) === JSON.stringify(b.body);
	const ok = a.status === b.status && sameShape;
	if (!ok) mismatches++;
	console.log(`| ${method} ${p} | ${a.status} ${a.ctype} | ${b.status} ${b.ctype} | ${sameShape ? (sameBody ? "identical" : "same shape") : "DIFFERENT"} | ${ok ? "" : "MISMATCH " + JSON.stringify(a.body ?? a.shape).slice(0, 80) + " vs " + JSON.stringify(b.body ?? b.shape).slice(0, 80)} |`);
}
console.log(`\nmismatches: ${mismatches}`);

// SSE on Hono: connect, trigger an event, read frames.
const ctl = new AbortController();
const sse = await fetch(`${H}/api/events`, { signal: ctl.signal });
console.log(`\nSSE /api/events: status=${sse.status} content-type=${sse.headers.get("content-type")} cache-control=${sse.headers.get("cache-control")}`);
const reader = sse.body.getReader();
const dec = new TextDecoder();
const frames = [];
let wake;
(async () => { try { for (;;) { const r = await reader.read(); if (r.done) break; frames.push(dec.decode(r.value)); wake?.(); } } catch {} })();
const within = async (ms) => {
	if (!frames.length) await new Promise((r) => { wake = r; setTimeout(r, ms); });
	return frames.shift() ?? null;
};
console.log("idle for 1.5s (no event, no ping yet):", (await within(1500)) === null ? "no frame, connection open" : "unexpected frame");
// a write that publishes an event: it only touches the temp data dir
const t0 = Date.now();
await fetch(`${H}/api/chats`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({}) }).then((r) => console.log("POST /api/chats (provokes chats-changed) ->", r.status));
const frame = await within(4000);
console.log(`SSE frame after ${Date.now() - t0} ms:`, frame === null ? "NONE (stream broken)" : JSON.stringify(frame));
if (frame === null) mismatches++;
ctl.abort();

// Access gates on Hono (separate processes with the relevant env).
const gatePort = await free();
const secret = "b".repeat(64);
const gate = start("hono", gatePort, { LH_DESKTOP_SERVER: "1", LH_DESKTOP_API_SECRET: secret });
const nextGatePort = await free();
const nextGate = start("next", nextGatePort, { LH_DESKTOP_SERVER: "1", LH_DESKTOP_API_SECRET: secret });
await Promise.all([until(`http://127.0.0.1:${gatePort}/`), until(`http://127.0.0.1:${nextGatePort}/api/graph`)]);
console.log("\n| gate case | Next | Hono |\n|---|---|---|");
const gateCases = [
	["desktop: no header", {}, "/api/graph"], ["desktop: wrong header", { "x-learnharness-desktop": "nope" }, "/api/graph"],
	["desktop: right header", { "x-learnharness-desktop": secret }, "/api/graph"],
];
for (const [label, headers, p] of gateCases) {
	const [a, b] = [await call(`http://127.0.0.1:${nextGatePort}`, "GET", p, headers), await call(`http://127.0.0.1:${gatePort}`, "GET", p, headers)];
	console.log(`| ${label} | ${a.status} ${JSON.stringify(a.body ?? a.shape).slice(0, 90)} | ${b.status} ${JSON.stringify(b.body ?? b.shape).slice(0, 90)} |`);
}
// browser-only mode, disallowed Host (fetch cannot set Host; use raw http)
const http = await import("node:http");
const rawGet = (port, host) => new Promise((res, rej) => http.get({ host: "127.0.0.1", port, path: "/api/graph", headers: { host } }, (r) => { let t = ""; r.on("data", (d) => (t += d)); r.on("end", () => res(`${r.statusCode} ${t.slice(0, 90)}`)); }).on("error", rej));
console.log("| browser-only: Host evil.example | " + await rawGet(nextPort, "evil.example") + " | " + await rawGet(honoPort, "evil.example") + " |");
console.log("| browser-only: Host localhost:3000 | " + await rawGet(nextPort, "localhost:3000") + " | " + await rawGet(honoPort, "localhost:3000") + " |");
stop();
process.exit(mismatches ? 1 : 0);
