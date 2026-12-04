import { readFileSync } from "node:fs";
import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string; homepage: string };

export default defineConfig({
	root: import.meta.dirname,
	plugins: [react(), tailwindcss()],
	resolve: {
		alias: [
			{ find: /^@\//, replacement: `${import.meta.dirname}/` },
			// src/core imports it for server-only helpers; see the shim.
			{ find: "node:crypto", replacement: path.join(import.meta.dirname, "client/shims/node-crypto.ts") },
		],
	},
	// Public build metadata only (build metadata for components/settings).
	define: {
		"process.env.LH_VERSION": JSON.stringify(pkg.version),
		"process.env.LH_HOMEPAGE": JSON.stringify(pkg.homepage),
	},
	build: { outDir: path.join(import.meta.dirname, "dist-client"), emptyOutDir: true, sourcemap: false },
	server: {
		// Server code, generated plugin packages and user data never reach the client graph.
		watch: { ignored: ["**/data/**", "**/dist/**", "**/dist-client/**", "**/dist-server/**", "**/core-plugins/**", "**/.fresh-data/**", "**/src/{server,agent,store,http}/**", "**/app/api/**", "**/tests/**", "**/docs/**", "**/electron/**"] },
	},
});
