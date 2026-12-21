/** TRIAL: the same route table served by Hyper (vendored under src/hyper/core)
 * instead of Hono. Bun-only (Hyper uses Bun.* APIs); Node and Electron keep
 * src/http/app.ts. Opt in with LH_HTTP_ENGINE=hyper under Bun.
 *
 * Hyper reads the body of every POST/PUT/PATCH/DELETE route before the handler
 * or any middleware runs, and has no opt-out. The route files read the body
 * themselves (request.json(), request.body.getReader()), so `rebuild` makes a
 * fresh Request from what Hyper already parsed. */
import type { Context } from "hono";
import { Hyper } from "../hyper/core/index.ts";
import { apiRequestRefusal } from "../server/desktop-access.ts";
import { dispatch } from "./app.ts";
import { compareSpecificity } from "./params.ts";
import { type Method, routes as defaultRoutes, type RouteEntry } from "./routes.ts";
import { createSpaHandler, type SpaOptions } from "./spa.ts";

const METHODS: readonly Method[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
const VERB = { GET: "get", POST: "post", PUT: "put", PATCH: "patch", DELETE: "delete", HEAD: "head", OPTIONS: "options" } as const;
/** Above the largest body a route accepts (plugin-documents: 26 MiB). */
const BODY_LIMIT_BYTES = 32 * 1024 * 1024;

export interface AppOptions {
	routes?: readonly RouteEntry[];
	env?: () => Record<string, string | undefined>;
	spa?: SpaOptions;
}

export interface HyperHttpApp {
	fetch(request: Request): Response | Promise<Response>;
	/** Hono's app.request(), so tests drive both engines the same way. */
	request(input: string, init?: RequestInit): Promise<Response>;
}

/** `/api/chats/[id]` → `/api/chats/:id`; `[...rest]` → `*`. */
const toHyperPath = (pattern: string): string =>
	pattern
		.split("/")
		.map((part) => (/^\[\.\.\.\w+\]$/.test(part) ? "*" : part.replace(/^\[(\w+)\]$/, ":$1")))
		.join("/");

function rebuild(req: Request, body: unknown): Request {
	if (body === undefined || req.method === "GET" || req.method === "HEAD") return req;
	const headers = new Headers(req.headers);
	headers.delete("content-length");
	let payload: BodyInit;
	if (body instanceof FormData) {
		headers.delete("content-type"); // new multipart boundary
		payload = body;
	} else if (body instanceof ArrayBuffer || typeof body === "string") payload = body;
	else if ((headers.get("content-type") ?? "").toLowerCase().startsWith("application/x-www-form-urlencoded")) {
		payload = new URLSearchParams(body as Record<string, string>);
	} else payload = JSON.stringify(body);
	return new Request(req.url, { method: req.method, headers, body: payload, signal: req.signal });
}

export function createApp(options: AppOptions = {}): HyperHttpApp {
	const env = options.env ?? (() => process.env);
	const spa = options.spa ? createSpaHandler(options.spa) : null;
	const app = new Hyper({
		security: { headers: false, rejectMethodOverride: false, requestTimeoutMs: 0, bodyLimitBytes: BODY_LIMIT_BYTES, hstsEnv: false },
	});

	const guarded = (inner: (req: Request) => Promise<Response>) => async (ctx: { req: Request; body?: unknown }) => {
		const req = rebuild(ctx.req, ctx.body);
		const pathname = new URL(req.url).pathname;
		try {
			if (pathname === "/api" || pathname.startsWith("/api/")) {
				const refusal = apiRequestRefusal(req, env());
				if (refusal) return Response.json({ error: refusal }, { status: 403, headers: { "Cache-Control": "no-store" } });
			}
			return await inner(req);
		} catch (error) {
			console.error("[http] unhandled route error:", error);
			return new Response("Internal Server Error", { status: 500 });
		}
	};

	const ordered = [...(options.routes ?? defaultRoutes)].sort((a, b) => compareSpecificity(a.pattern, b.pattern));
	for (const entry of ordered) {
		const path = toHyperPath(entry.pattern);
		const handler = guarded((req) => dispatch(entry, req));
		for (const m of METHODS) (app[VERB[m]] as (p: string, h: unknown) => unknown).call(app, path, handler);
	}

	const notFound = guarded(async (req) => {
		if (!spa) return new Response("Not Found", { status: 404 });
		const shim = { req: { url: req.url, method: req.method, header: (name: string) => req.headers.get(name) ?? undefined } };
		return spa(shim as unknown as Context);
	});
	for (const m of METHODS) {
		(app[VERB[m]] as (p: string, h: unknown) => unknown).call(app, "/", notFound);
		(app[VERB[m]] as (p: string, h: unknown) => unknown).call(app, "/*", notFound);
	}

	const fetch = app.fetch;
	return {
		fetch,
		request: async (input, init) => fetch(new Request(/^https?:/.test(input) ? input : `http://localhost${input}`, init)),
	};
}
