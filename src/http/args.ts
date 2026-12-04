/** `-H/--hostname` and `-p/--port` for the dev and production server entries
 * (`npm run dev -- -H 0.0.0.0`). */
export function flag(names: readonly string[], fallback: string, args: readonly string[] = process.argv.slice(2)): string {
	for (let i = 0; i < args.length; i++) {
		const arg = args[i]!;
		for (const name of names) {
			if (arg === name) return args[i + 1] ?? fallback;
			if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
		}
	}
	return fallback;
}

/** Next used to load `.env.local` and `.env` into process.env for `dev` and
 * `start`; the Hono entries do the same (never in the packaged server, which
 * has no such files). Real environment variables win, as with Next. */
export function loadDotEnv(directory: string): void {
	if (process.env.LH_DESKTOP_SERVER === "1") return;
	for (const name of [".env.local", ".env"]) {
		const file = `${directory}/${name}`;
		try { process.loadEnvFile(file); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
	}
}
