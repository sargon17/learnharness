/** Hono server entry: the child-process role `.next/standalone/server.js`
 * plays today. Dev: `npm run server:dev`. Phase 3 bundles this file.
 *
 * Env contract (set by electron/main.cjs startServer): PORT, HOSTNAME,
 * LH_DATA_DIR, LH_AUTH_FILE, LH_DESKTOP_SERVER, LH_DESKTOP_API_SECRET. The
 * chatgpt/subscription credential bridges talk over process.send/"message"
 * from inside the route modules and need nothing from this file. */
import { serve } from "@hono/node-server";
import { runServerStartup } from "../server/startup.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3000);
// Unlike Next's 0.0.0.0 default, stay on loopback unless told otherwise.
const hostname = process.env.HOSTNAME || "127.0.0.1";

await runServerStartup();
const server = serve({ fetch: createApp().fetch, port, hostname }, (info) => {
	console.log(`[lh-server] listening on http://${info.address.includes(":") ? `[${info.address}]` : info.address}:${info.port}`);
});

// main.cjs stops the child with SIGTERM; exit through process "exit" handlers.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
	process.once(signal, () => {
		server.close();
		process.exit(0);
	});
}
