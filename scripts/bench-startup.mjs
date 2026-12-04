/**
 * bench-startup.mjs — startup timings for the real, packaged Electron app.
 *
 * Builds nothing. Prerequisite (produces dist/linux-unpacked):
 *   npm run build && node scripts/build-server.mjs && npx electron-builder --linux --dir
 *
 * Each launch spawns the app with an isolated --user-data-dir (a throwaway
 * dir under os.tmpdir(), never the real profile) and a free
 * --remote-debugging-port, then records milliseconds from spawn to:
 *   serverSpawn   the shell's "starting server:" log line
 *   serverUp      the shell's "server up:" log line
 *   navStart      the window's navigation start (performance.timeOrigin)
 *   htmlEnd       first HTML response end
 *   dcl, load     DOMContentLoaded and load event end
 *   dataShown     the last of /api/graph, /api/graph/costs, /api/chats finished
 * Page timings come from the page's Performance API read over CDP, so
 * attaching late loses nothing. Log lines are timed when they arrive on the
 * app's stdout. rssMB is main + all descendant processes after dataShown
 * (sum of RSS: shared pages count once per process).
 *
 * Modes: cold = fresh profile per launch; repeat = one profile reused across
 * the launches (cache effects show from launch 3).
 *
 * Usage:
 *   node scripts/bench-startup.mjs [--runs 5] [--mode cold|repeat|both]
 *     [--app <executable>] [--out <file.json>]
 * --app defaults to dist/linux-unpacked/learnharness; point it at another
 * build's executable to benchmark that (for example a macOS .app's
 * Contents/MacOS binary). The windows open on the current desktop session.
 */
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import * as fs from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";

const puppeteer = createRequire(import.meta.url)("puppeteer-core");
const ROOT = path.resolve(import.meta.dirname, "..");
const TIMEOUT_MS = 60_000;
const API_PATHS = ["/api/graph", "/api/graph/costs", "/api/chats"];

function arg(name, fallback) {
	const i = process.argv.indexOf(`--${name}`);
	return i === -1 ? fallback : process.argv[i + 1];
}
const RUNS = Number(arg("runs", "5"));
const MODE = arg("mode", "both");
const APP = path.resolve(arg("app", path.join(ROOT, "dist", "linux-unpacked", "learnharness")));
const OUT = path.resolve(arg("out", path.join(ROOT, "dist", "bench-startup.json")));

if (!Number.isInteger(RUNS) || RUNS < 1 || !["cold", "repeat", "both"].includes(MODE)) {
	console.error("usage: bench-startup.mjs [--runs N] [--mode cold|repeat|both] [--app path] [--out file]");
	process.exit(1);
}
if (!fs.existsSync(APP)) {
	console.error(`[bench] app not found: ${APP}\nBuild it first: npm run build && node scripts/build-server.mjs && npx electron-builder --linux --dir`);
	process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (a) => {
	const s = a.filter((x) => x != null).sort((x, y) => x - y);
	if (!s.length) return null;
	const h = s.length >> 1;
	return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

function freePort() {
	return new Promise((resolve, reject) => {
		const s = net.createServer();
		s.once("error", reject);
		s.listen(0, "127.0.0.1", () => {
			const { port } = s.address();
			s.close(() => resolve(port));
		});
	});
}

function getJSON(url) {
	return new Promise((resolve) => {
		const req = http.get(url, (res) => {
			let body = "";
			res.on("data", (c) => (body += c));
			res.on("end", () => {
				try {
					resolve(JSON.parse(body));
				} catch {
					resolve(null);
				}
			});
		});
		req.on("error", () => resolve(null));
	});
}

/** pid plus every descendant, from one `ps` snapshot. Returns summed RSS in MB. */
function treeRssMB(rootPid) {
	const rows = execFileSync("ps", ["-eo", "pid=,ppid=,rss="], { encoding: "utf8" })
		.trim()
		.split("\n")
		.map((l) => l.trim().split(/\s+/).map(Number));
	const keep = new Set([rootPid]);
	for (let grew = true; grew; ) {
		grew = false;
		for (const [pid, ppid] of rows) if (keep.has(ppid) && !keep.has(pid)) (keep.add(pid), (grew = true));
	}
	return rows.filter(([pid]) => keep.has(pid)).reduce((n, [, , kb]) => n + kb, 0) / 1024;
}

async function until(fn, what) {
	const end = Date.now() + TIMEOUT_MS;
	for (;;) {
		const v = await fn();
		if (v) return v;
		if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
		await sleep(10);
	}
}

async function launch(profile) {
	const debugPort = await freePort();
	const args = [`--user-data-dir=${profile}`, `--remote-debugging-port=${debugPort}`];
	const t0 = Date.now();
	// detached: own process group, so one kill reaches Chromium helpers and the server child.
	const child = spawn(APP, args, { detached: true, stdio: ["ignore", "pipe", "pipe"] });
	const lines = { spawned: null, serverSpawn: null, serverUp: null };
	let url = null;
	let exited = null;
	child.on("exit", (code, signal) => (exited = `code=${code} signal=${signal}`));
	let buf = "";
	const onData = (chunk) => {
		const now = Date.now();
		buf += chunk.toString();
		let nl;
		while ((nl = buf.indexOf("\n")) !== -1) {
			const line = buf.slice(0, nl);
			buf = buf.slice(nl + 1);
			if (line.includes("starting server:") && lines.serverSpawn == null) lines.serverSpawn = now - t0;
			const m = line.match(/server up: (http:\/\/\S+)/);
			if (m && lines.serverUp == null) {
				lines.serverUp = now - t0;
				url = m[1];
			}
		}
	};
	child.stdout.on("data", onData);
	child.stderr.on("data", () => {});

	try {
		await until(() => url || (exited && Promise.reject(new Error(`app exited early: ${exited}`))), "server up log line");
		const origin = new URL(url).origin;
		const target = await until(async () => {
			const list = await getJSON(`http://127.0.0.1:${debugPort}/json/list`);
			return list?.find((t) => t.type === "page" && t.url.startsWith(origin));
		}, "window pointed at the server");
		const browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${debugPort}`, defaultViewport: null });
		try {
			const page = await until(async () => (await browser.pages()).find((p) => p.url().startsWith(origin)), "page handle");
			const t = await until(async () => {
				const r = await page.evaluate((paths) => {
					const nav = performance.getEntriesByType("navigation")[0];
					if (!nav || !nav.loadEventEnd) return null;
					const res = performance.getEntriesByType("resource");
					const api = paths.map((p) => res.filter((e) => new URL(e.name).pathname === p).map((e) => e.responseEnd));
					if (api.some((a) => !a.length)) return null;
					return {
						origin: performance.timeOrigin,
						htmlEnd: nav.responseEnd,
						dcl: nav.domContentLoadedEventEnd,
						load: nav.loadEventEnd,
						dataShown: Math.max(...api.map((a) => Math.min(...a))),
						resources: res.length,
					};
				}, API_PATHS);
				return r;
			}, "load and the three home API requests");
			const rssMB = treeRssMB(child.pid);
			const rel = (ms) => +(t.origin + ms - t0).toFixed(1);
			return {
				serverSpawn: lines.serverSpawn,
				serverUp: lines.serverUp,
				navStart: rel(0),
				htmlEnd: rel(t.htmlEnd),
				dcl: rel(t.dcl),
				load: rel(t.load),
				dataShown: rel(t.dataShown),
				rssMB: +rssMB.toFixed(0),
				resourceEntries: t.resources,
			};
		} finally {
			browser.disconnect();
		}
	} finally {
		await shutdown(child);
	}
}

async function shutdown(child) {
	const alive = () => {
		try {
			process.kill(-child.pid, 0);
			return true;
		} catch {
			return false;
		}
	};
	for (const sig of ["SIGTERM", "SIGKILL"]) {
		if (!alive()) break;
		try {
			process.kill(-child.pid, sig);
		} catch {
			/* gone */
		}
		for (let i = 0; i < 100 && alive(); i++) await sleep(50);
	}
}

const mkProfile = () => fs.mkdtempSync(path.join(os.tmpdir(), "lh-bench-"));
const COLS = ["serverSpawn", "serverUp", "navStart", "htmlEnd", "dcl", "load", "dataShown", "rssMB"];
const results = {};

for (const mode of MODE === "both" ? ["cold", "repeat"] : [MODE]) {
	results[mode] = [];
	let shared = mode === "repeat" ? mkProfile() : null;
	try {
		for (let i = 1; i <= RUNS; i++) {
			const profile = shared ?? mkProfile();
			try {
				const r = await launch(profile);
				results[mode].push({ run: i, ...r });
				console.error(`[bench] ${mode} ${i}/${RUNS} dataShown=${r.dataShown}ms`);
			} finally {
				if (!shared) fs.rmSync(profile, { recursive: true, force: true });
			}
		}
	} finally {
		if (shared) fs.rmSync(shared, { recursive: true, force: true });
	}
}

const summary = {};
const fmt = (v) => (v == null ? "-" : String(Math.round(v))).padStart(12);
console.log(`\nms from spawn (rssMB = main + children, MB). app: ${APP}`);
for (const [mode, rows] of Object.entries(results)) {
	summary[mode] = Object.fromEntries(COLS.map((c) => [c, median(rows.map((r) => r[c]))]));
	console.log(`\n${mode}` + (mode === "repeat" ? " (one profile, per launch)" : ""));
	console.log(["run".padStart(8), ...COLS.map((c) => c.padStart(12))].join(""));
	for (const r of rows) console.log([String(r.run).padStart(8), ...COLS.map((c) => fmt(r[c]))].join(""));
	console.log(["median".padStart(8), ...COLS.map((c) => fmt(summary[mode][c]))].join(""));
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(
	OUT,
	JSON.stringify(
		{
			date: new Date().toISOString(),
			app: APP,
			runs: RUNS,
			machine: { platform: process.platform, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, node: process.version },
			summary,
			results,
		},
		null,
		2,
	),
);
console.log(`\nfull results: ${OUT}`);
