/** Hono server entry, the child process Electron spawns. `npm start` runs it
 * from source against the Vite build (`npm run build`); `npm run server:dev` is
 * the same server (API-only without a build); `npm run dev` uses
 * src/http/dev.ts instead. scripts/build-server.mjs bundles this file into
 * dist-server/standalone/server.mjs, where config.ts's ROOT is that directory.
 *
 * Env contract (set by electron/main.cjs startServer): PORT, HOSTNAME,
 * LH_DATA_DIR, LH_AUTH_FILE, LH_DESKTOP_SERVER, LH_DESKTOP_API_SECRET;
 * LH_CLIENT_DIR overrides where the built client lives (default dist-client/
 * under ROOT). The chatgpt/subscription credential bridges talk over process.send/"message"
 * from inside the route modules and need nothing from this file. */
import { existsSync } from "node:fs";
import path from "node:path";
import { serve } from "@hono/node-server";
import { ROOT } from "../../config.ts";
import { runServerStartup } from "../server/startup.ts";
import { createApp } from "./app.ts";
import { flag, loadDotEnv } from "./args.ts";

loadDotEnv(ROOT);
const port = Number(flag(["-p", "--port"], process.env.PORT ?? "3000"));
// Unlike Next's 0.0.0.0 default, stay on loopback unless told otherwise.
const hostname = flag(["-H", "--hostname"], process.env.HOSTNAME || "127.0.0.1");

const clientDir = path.resolve(process.env.LH_CLIENT_DIR || path.join(ROOT, "dist-client"));
const spa = existsSync(path.join(clientDir, "index.html")) ? { clientDir } : undefined;
if (!spa) console.warn(`[lh-server] no client build at ${clientDir}: serving /api only (run \`npm run build\`)`);

await runServerStartup();
const server = serve({ fetch: createApp({ spa }).fetch, port, hostname }, (info) => {
	console.log(`[lh-server] listening on http://${info.address.includes(":") ? `[${info.address}]` : info.address}:${info.port}`);
});

// main.cjs stops the child with SIGTERM; exit through process "exit" handlers.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
	process.once(signal, () => {
		server.close();
		process.exit(0);
	});
}
