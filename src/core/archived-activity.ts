import type { ImageContent } from "@earendil-works/pi-ai";
import type { LhMessage } from "./native-messages.ts";

function fields(value: unknown): Record<string, unknown> {
	return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown): string {
	if (typeof value === "string") return value;
	if (typeof value === "boolean" || typeof value === "number") return String(value);
	if (!value) return "";
	return JSON.stringify(value, null, 2);
}

function image(value: unknown): value is ImageContent {
	const item = fields(value);
	return item.type === "image" && typeof item.data === "string" && typeof item.mimeType === "string"
		&& /^image\/(png|jpeg|webp|gif)$/.test(item.mimeType);
}

/** Only saved, learner-facing fields. Never render tool arguments, schemas or solutions. */
export function archivedActivity(prompt: unknown, response?: unknown) {
	const record = fields(response);
	const images = Object.values(fields(record.images)).flat().filter(image);
	const answer = record.kind === "plugin-question" ? record.answer : record.submission;
	const body = [text(prompt), text(answer), text(record.readingThinking), text(record.thinking)].filter(Boolean);
	return { text: body.join("\n\n"), images };
}

export function archivedQuestion(message: LhMessage, index: number) {
	if (!("lhQuestions" in message)) return;
	const map = fields(message.lhQuestions);
	if (!Object.hasOwn(map, index)) return;
	const snapshot = fields(map[index]);
	return { id: typeof snapshot.questionId === "string" ? snapshot.questionId : undefined, prompt: fields(snapshot.input).question };
}

export function archivedResult(value: unknown) {
	const result = fields(value);
	if (result.pluginProblem) return archivedActivity(fields(fields(result.pluginProblem).input).statement);
	if (result.kind === "plugin-question") return archivedActivity(undefined, result);
}
