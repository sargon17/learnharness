/** Next runs this once per server process; the Hono server calls the same
 * startup work from src/http/server.ts. */
export async function register() {
	if (process.env.NEXT_RUNTIME === "nodejs") {
		const { runServerStartup } = await import("./src/server/startup.ts");
		await runServerStartup();
	}
}
