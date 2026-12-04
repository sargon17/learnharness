/** `-H/--hostname` and `-p/--port` for the dev and production server entries
 * (`npm run dev -- -H 0.0.0.0`, as with `next dev`). */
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
