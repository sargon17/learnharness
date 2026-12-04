import { DEFAULT_THEME, type AppearanceSettings, type Theme } from "@/src/core";

/** The first-paint theme the server put in index.html (src/http/spa.ts):
 * the record's appearance delta and the resolved active theme. */
export interface Boot { appearance: AppearanceSettings | undefined; theme: Theme }

export function readBoot(): Boot {
	try {
		const raw = document.getElementById("lh-boot")?.textContent;
		if (raw) {
			const parsed = JSON.parse(raw) as { appearance: AppearanceSettings | null; theme: Theme };
			return { appearance: parsed.appearance ?? undefined, theme: parsed.theme };
		}
	} catch { /* fall through to the default theme */ }
	return { appearance: undefined, theme: DEFAULT_THEME };
}
