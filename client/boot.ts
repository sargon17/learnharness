import { DEFAULT_THEME, type AppearanceSettings, type Theme } from "@/src/core";

/** The first-paint theme the server put in index.html (src/http/spa.ts):
 * the record's appearance delta and the resolved active theme. */
export interface Boot { appearance: AppearanceSettings | undefined; theme: Theme }

declare global {
	interface Window { __lhEarly?: Record<string, Promise<Response>> }
}

/** The response index.html already requested for `url`, else a new fetch.
 * Each early read goes to its first caller only; later calls fetch afresh. */
export function earlyFetch(url: string, init?: RequestInit): Promise<Response> {
	const early = window.__lhEarly?.[url];
	if (!early) return fetch(url, init);
	delete window.__lhEarly![url];
	return early;
}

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
