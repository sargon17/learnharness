"use client";

// Adapted from AI Elements Prompt Input (https://registry.ai-sdk.dev/prompt-input.json).
// The inner form owns submission so question forms can use the same shell.
// PathInput and AttachFilesButton keep file references local to the desktop.
import type { ComponentProps } from "react";
import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { InputGroup, InputGroupButton } from "@/components/ui/input-group";

// Keep the Prompt Input shell mounted when a question replaces the editor.
export function PromptInput({ children, ref, inline }: Pick<ComponentProps<"div">, "children" | "ref"> & { inline?: boolean }) {
	if (inline) return <div data-attachment-composer="">{children}</div>;
	return (
		<InputGroup ref={ref} data-attachment-composer=""
			className="lh-composer pointer-events-auto block h-auto overflow-hidden rounded-xl border-transparent bg-accent shadow-none dark:bg-accent">
			{children}
		</InputGroup>
	);
}

export function PromptInputSubmit({ status, onStop, sendLabel, disabled }: {
	status: "ready" | "streaming";
	onStop: () => void;
	sendLabel: string;
	disabled: boolean;
}) {
	const stopping = status === "streaming";
	return (
		<InputGroupButton
			data-chat-send=""
			size="icon-sm"
			type={stopping ? "button" : "submit"}
			variant="ghost"
			aria-label={stopping ? "Stop" : sendLabel}
			disabled={disabled}
			onClick={stopping ? onStop : undefined}
			className="size-10 rounded-lg disabled:opacity-40"
		>
			{stopping ? <SquareIcon className="size-4" /> : <ArrowUpIcon className="size-5" />}
		</InputGroupButton>
	);
}
