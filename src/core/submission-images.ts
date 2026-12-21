import type { ImageContent } from "@earendil-works/pi-ai";

export interface SubmissionOccurrence {
	messageId: string;
	contentIndex: number;
	toolCallId: string;
	toolName: string;
}

export interface SubmissionImages {
	readonly answer?: readonly Readonly<ImageContent>[];
	readonly thinking?: readonly Readonly<ImageContent>[];
	readonly readingThinking?: readonly Readonly<ImageContent>[];
}
const imageMimeTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function object(value: unknown): Record<string, unknown> {
	if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("Submission must contain objects");
	return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: readonly string[], required: readonly string[] = allowed): void {
	if (Object.keys(value).some(key => !allowed.includes(key)) || required.some(key => !Object.hasOwn(value, key))) throw new Error("Unexpected or missing submission fields");
}
/** Structural browser validation only. Byte sniffing/normalization belongs to server admission. */
export function prepareSubmissionImage(value: unknown): Readonly<ImageContent> {
	const item = object(value);
	keys(item, ["type", "data", "mimeType"]);
	if (item.type !== "image" || typeof item.mimeType !== "string" || !imageMimeTypes.has(item.mimeType) || typeof item.data !== "string" || !item.data.length || !base64.test(item.data)) throw new Error("Submission images require PNG, JPEG, WebP or GIF native base64 image blocks");
	// Padding bits must be zero; accepting a permissive decoder's truncated input
	// would hide malformed data rather than validate native base64.
	if ((item.data.endsWith("==") && (alphabet.indexOf(item.data.at(-3)!) & 15) !== 0) || (item.data.endsWith("=") && !item.data.endsWith("==") && (alphabet.indexOf(item.data.at(-2)!) & 3) !== 0)) throw new Error("Submission image data must be canonical base64");
	return Object.freeze({ type: "image", data: item.data, mimeType: item.mimeType });
}
function imageList(value: unknown): readonly Readonly<ImageContent>[] {
	if (!Array.isArray(value)) throw new Error("Submission images must be an array");
	return value.map(prepareSubmissionImage);
}
/** Detached transport array; structural validation only, with server byte processing still required. */
export function validateSubmissionImageArray(value: unknown): ImageContent[] {
	return imageList(value).map(image => ({ ...image }));
}
/** Validate optional transport channels and omit empty image arrays on write. */
export function validateSubmissionImages(value: unknown): SubmissionImages {
	const item = object(value);
	keys(item, ["answer", "thinking", "readingThinking"], []);
	const result: Record<string, readonly Readonly<ImageContent>[]> = {};
	for (const key of ["answer", "thinking", "readingThinking"] as const) {
		if (!Object.hasOwn(item, key)) continue;
		const images = imageList(item[key]);
		if (images.length) result[key] = images;
	}
	return result;
}
