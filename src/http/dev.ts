/** `npm run dev`: one origin for the whole app. /api goes to the Hono app
 * (route handlers load lazily, as in production); everything else goes to a
 * Vite dev server in middleware mode, with index.html rendered through the
 * same theme injection the production server uses. Flags: -H/--hostname,
 * -p/--port (`npm run dev -- -H 0.0.0.0`). */
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { getRequestListener } from "@hono/node-server";
import { createServer as createVite } from "vite";
import { runServerStartup } from "../server/startup.ts";
import { flag, loadDotEnv } from "./args.ts";
import { createApp } from "./app.ts";
import { renderIndexHtml } from "./spa.ts";

const root = path.resolve(import.meta.dirname, "../..");
loadDotEnv(root);
const hostname = flag(["-H", "--hostname"], process.env.HOSTNAME || "localhost");
const port = Number(flag(["-p", "--port"], process.env.PORT ?? "3000"));

await runServerStartup();
const api = getRequestListener(createApp().fetch);

let vite!: Awaited<ReturnType<typeof createVite>>;
const server = http.createServer((req, res) => {
	const pathname = (req.url ?? "/").split("?")[0]!;
	if (pathname === "/api" || pathname.startsWith("/api/")) return void api(req, res);
	vite.middlewares(req, res, async () => {
		// Vite found no file: a page route. Render index.html like production.
		if (req.method !== "GET" && req.method !== "HEAD") { res.statusCode = 404; return void res.end("Not Found"); }
		try {
			const template = await fs.readFile(path.join(root, "index.html"), "utf8");
			const html = await vite.transformIndexHtml(req.url ?? "/", renderIndexHtml(template));
			res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
			res.end(req.method === "HEAD" ? undefined : html);
		} catch (error) {
			vite.ssrFixStacktrace(error as Error);
			console.error(error);
			res.statusCode = 500;
			res.end("Internal Server Error");
		}
	});
});

vite = await createVite({
	root,
	appType: "custom",
	server: { middlewareMode: { server }, ws: { server }, allowedHosts: hostname === "localhost" ? undefined : true },
});

server.listen(port, hostname, () => {
	console.log(`[lh-dev] ready on http://${hostname}:${port}`);
});

for (const signal of ["SIGTERM", "SIGINT"] as const) {
	process.once(signal, () => {
		void vite.close().finally(() => process.exit(0));
		server.close();
	});
}
