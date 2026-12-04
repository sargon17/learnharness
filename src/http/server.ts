/** Hono server entry, the child process Electron spawns. `npm start` runs it
 * from source against the Vite build (`npm run build`); `npm run server:dev` is
 * the same server (API-only without a build); `npm run dev` uses
 * src/http/dev.ts instead. scripts/build-server.mjs bundles this file into
 * dist-server/standalone/server.mjs, where config.ts's ROOT is that directory.
 *
 * Env contract (set by electron/main.cjs startServer): PORT (0 there: the
 * shell's own front listener owns the app origin and forwards /api), LH_HOST,
 * LH_DATA_DIR, LH_AUTH_FILE, LH_DESKTOP_SERVER, LH_DESKTOP_API_SECRET. The
 * generic HOSTNAME is never read (Docker and CI export it). The chatgpt/subscription credential bridges talk over process.send/"message"
 * from inside the route modules and need nothing from this file. */
import { existsSync } from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { ROOT } from "../../config.ts";
import { runServerStartup } from "../server/startup.ts";
import { createApp } from "./app.ts";
import { listenArgs, loadDotEnv } from "./args.ts";
import { routes } from "./routes.ts";

/** What the home page reads on launch (the route table's patterns). */
const FIRST_READS = new Set(["/api/settings", "/api/graph", "/api/graph/costs", "/api/graph/sources", "/api/graph/status",
	"/api/graph/render-settings", "/api/chats", "/api/models", "/api/themes", "/api/plugins", "/api/activity", "/api/stt/token", "/api/events"]);

loadDotEnv(ROOT, "production");
const args = listenArgs();
const port = Number(args.port ?? process.env.PORT ?? "3000");
// Unlike Next's 0.0.0.0 default, stay on loopback unless told (-H or LH_HOST).
const hostname = args.hostname ?? process.env.LH_HOST ?? "127.0.0.1";

const clientDir = path.join(ROOT, "dist-client");
const spa = existsSync(path.join(clientDir, "index.html")) ? { clientDir } : undefined;
if (!spa) console.warn(`[lh-server] no client build at ${clientDir}: serving /api only (run \`npm run build\`)`);

await runServerStartup();
const server = serve({ fetch: createApp({ spa }).fetch, port, hostname }, (info) => {
	console.log(`[lh-server] listening on http://${info.address.includes(":") ? `[${info.address}]` : info.address}:${info.port}`);
	// The desktop shell (PORT=0) forwards /api here once it hears the port.
	process.send?.({ channel: "lh:server", op: "listening", port: info.port });
	// The window's first reads arrive while its bundle still evaluates: load
	// their route modules in that idle time, not on the first request.
	for (const entry of routes) if (FIRST_READS.has(entry.pattern)) entry.load().catch(() => {});
});

// main.cjs stops the child with SIGTERM. The default would skip process "exit"
// handlers (web-subscriptions closes its browser there), so exit explicitly.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
	process.once(signal, () => {
		server.close();
		process.exit(0);
	});
}
