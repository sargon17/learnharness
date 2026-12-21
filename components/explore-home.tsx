"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { ChevronRightIcon, NetworkIcon, PlusIcon } from "lucide-react";
import { earlyFetch, useHomeDataMark } from "@/client/boot";
import { exploreTopics, type ChatSummary, type SourceDirectory } from "@/src/core";
import { Link, usePathname } from "./navigation";
import { useServerEvent, useServerResync } from "./server-events";
import { useZeroKeys } from "./setup-cta";
import { SetupDialog } from "./setup-dialog";
import { ProviderKeyAction, SidebarToggle, useSidebar } from "./sidebar";
import { Hint } from "./ui/hint";

type Topics = ReturnType<typeof exploreTopics<ChatSummary>>;

function useTopics() {
	const [topics, setTopics] = useState<Topics>();
	const [failed, setFailed] = useState(false);
	const version = useRef(0);
	const refresh = useCallback(async () => {
		const request = ++version.current;
		try {
			const [list, sources] = await Promise.all([earlyFetch("/api/chats"), earlyFetch("/api/graph/sources")]);
			if (!list.ok || !sources.ok) throw new Error("Could not load topics");
			const { chats }: { chats: ChatSummary[] } = await list.json();
			const { organization }: SourceDirectory = await sources.json();
			if (request !== version.current) return;
			setTopics(exploreTopics(chats, organization));
			setFailed(false);
		} catch {
			if (request === version.current) setFailed(true);
		}
	}, []);
	useEffect(() => {
		void refresh();
		return () => { version.current++; };
	}, [refresh]);
	useServerEvent("sources-changed", refresh);
	useServerEvent("chats-changed", refresh);
	useServerEvent("turn-settled", refresh);
	useServerResync(refresh);
	useHomeDataMark(topics !== undefined);
	return { topics, failed, refresh };
}

const focus = "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const action = `inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground motion-safe:active:scale-[.97] ${focus}`;

const topicKey = (topic: Topics[number]) => topic.id === null ? "unfiled" : `folder-${topic.id}`;

function TopicMap({ topics }: { topics: Topics }) {
	const [selection, select] = useState<string>();
	const current = topics.find(t => topicKey(t) === selection) ?? topics[0];
	if (!current) return null;
	const latest = topics.map(topic => topic.sessions[0]).filter(chat => chat !== undefined)
		.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
	return (
		<>
			{latest && (
				<Link href={`/chat/${encodeURIComponent(latest.id)}`} data-testid="resume-session"
					className={`mt-4 mb-8 flex min-h-14 items-center gap-4 border-b border-border py-3 hover:bg-accent/40 ${focus}`}>
					<span className="text-sm text-muted-foreground">Continue</span>
					<span className="min-w-0 flex-1 truncate font-medium">{latest.title}</span>
					<ChevronRightIcon aria-hidden className="size-4 shrink-0" />
				</Link>
			)}
			{topics.length > 1 && (
				<SegmentedControl aria-label="Topics" value={topicKey(current)} onValueChange={value => { if (value) select(value); }} className="mb-5 flex gap-1 overflow-x-auto py-1">
					{topics.map(topic => (
						<SegmentedControlItem key={topicKey(topic)} value={topicKey(topic)} title={topic.name}
							className={`max-w-60 shrink-0 truncate rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-accent/50 data-checked:bg-accent data-checked:text-foreground ${focus}`}>
							{topic.name}
						</SegmentedControlItem>
					))}
				</SegmentedControl>
			)}
			<section aria-labelledby="topic-title">
				<div className="mb-3 flex items-center justify-between gap-3 text-muted-foreground">
					<h2 id="topic-title" className="min-w-0 break-words font-medium">{topics.length === 1 && current.id === null ? "Sessions" : current.name}</h2>
					<span className="shrink-0 text-sm">{current.sessions.length} {current.sessions.length === 1 ? "session" : "sessions"}</span>
				</div>
				{!current.sessions.length && <p className="text-sm text-muted-foreground">No sessions in this folder yet.</p>}
				{current.sessions.map(chat => (
					<Link key={chat.id} href={`/chat/${encodeURIComponent(chat.id)}`}
						className={`flex min-h-12 items-center gap-2 border-t border-border/60 px-1 py-2 hover:bg-accent/40 ${focus}`}>
						<span className="min-w-0 flex-1 truncate" title={chat.title}>{chat.title}</span>
						<span className="text-sm text-muted-foreground">{chat.kind === "practice" ? "Practice" : "Teaching"}</span>
						<ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
					</Link>
				))}
			</section>
		</>
	);
}

export function ExploreHome() {
	const { topics, failed, refresh } = useTopics();
	const zeroKeys = useZeroKeys();
	const { open: sidebarOpen } = useSidebar();
	const [setup, setSetup] = useState(false);
	return (
		<div className="relative h-dvh">
			<div className="lh-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<div className="absolute inset-0">
				<main className="absolute inset-x-0 bottom-0 top-13 flex flex-col overflow-y-auto font-ui text-base" data-testid="explore-home">
					<div className="mx-auto w-full max-w-[44rem] px-6 pt-10 pb-20">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<h1 className="text-[28px] font-[560] leading-tight tracking-[-.04em]">Library</h1>
							<Link href="/chat/new" className={action}><PlusIcon aria-hidden className="size-4" />New topic</Link>
						</div>
						{failed && <p role="alert">Couldn’t load your library. <button className={action} onClick={refresh}>Retry</button></p>}
						{!failed && !topics && <p role="status">Loading…</p>}
						{topics && <TopicMap topics={topics} />}
					</div>
				</main>
			</div>
			<header className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-3 px-3 py-2">
				<div className="pointer-events-auto contents"><SidebarToggle /></div>
				{!sidebarOpen && <Hint label="Graph view" action="jump-graph">
					<Link href="/?view=graph" className={`lh-no-drag pointer-events-auto ml-auto ${action}`}><NetworkIcon aria-hidden className="size-4" />Graph</Link>
				</Hint>}
			</header>
			{zeroKeys && <ProviderKeyAction onOpen={() => setSetup(true)} />}
			<SetupDialog open={setup} onClose={() => setSetup(false)} onDone={() => setSetup(false)} />
		</div>
	);
}
