import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { Message } from "@earendil-works/pi-ai";
import { toLlmMessages } from "../core/native-messages.ts";
import { storyGuide } from "./story-writer.ts";

// A fast path only. Other languages and indirect requests can still discover story_guide.
function wantsStory(messages: readonly AgentMessage[]): boolean {
	for (let i = messages.length - 1; i >= 0; i--) {
		const m = messages[i]!;
		if (m.role === "toolResult" && m.toolName === "story_guide" && !m.isError) return true;
		if (m.role === "custom" || (m.role === "toolResult" && m.toolName === "story")) return false;
		if (m.role !== "user") continue;
		const text = typeof m.content === "string" ? m.content : m.content.map((b) => (b.type === "text" ? b.text : "")).join(" ");
		if (/\b(?:no|never|without|don['’]t|do not|skip)\b[^.!?\n]{0,55}\bstor(?:y|ies)\b/i.test(text)) return false;
		return /(?:\b(?:tell|make|create|generate|write|give|play|open|start|show|use|want|like)\b(?:\s+(?:me|us|to|a|an|the|another|new|short|visual|narrated|animated|little|quick|interactive|your|one|more)){0,7}|\b(?:as|into) (?:a |an )?(?:narrated |visual )*|^\s*(?:a |one |another )?)\s*\bstory\b/i.test(
			text,
		);
	}
	return false;
}

/** Keep the guide out of the stored transcript and the reusable prompt prefix. */
export function storyRequestMessages(messages: readonly AgentMessage[]): Message[] {
	const out = toLlmMessages(messages);
	if (wantsStory(messages)) out.push({ role: "system", content: storyGuide(), timestamp: messages.at(-1)?.timestamp ?? 0 });
	return out;
}
