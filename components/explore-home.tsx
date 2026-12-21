"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRightIcon, NetworkIcon, PlusIcon } from "lucide-react";
import { earlyFetch, useHomeDataMark } from "@/client/boot";
import { exploreTopics, type ChatSummary, type SourceDirectory } from "@/src/core";
import { Link, usePathname } from "./navigation";
import { SurfaceRegion, usePageSurfaceBoundary, useSurfaceChromeStyle } from "./plugin-surfaces";
import { useServerEvent, useServerResync } from "./server-events";
import { useZeroKeys } from "./setup-cta";
import { SetupDialog } from "./setup-dialog";
import { ProviderKeyAction, SidebarToggle } from "./sidebar";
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

const colors = ["text-[#588fe0] dark:text-[#8eb6ff]", "text-[#39977c] dark:text-[#56aa8f]", "text-[#c97039] dark:text-[#ce8351]"];

function Orbit({ index }: { index: number }) {
	const n = index % colors.length;
	return (
		<svg aria-hidden="true" viewBox="0 0 160 148" className={`w-[88%] max-w-40 ${colors[n]}`}>
			{Array.from({ length: 18 }, (_, i) => (
				<ellipse key={i} cx="80" cy="74" rx={60 - i * 0.64} ry={18 + n * 4}
					transform={`rotate(${i * (n + 1) * 5 + n * 28} 80 74)`}
					fill="none" stroke="currentColor" strokeWidth=".8" opacity=".8" />
			))}
			<circle cx="80" cy="74" r="5" fill="currentColor" />
		</svg>
	);
}

const focus = "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const action = `inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm text-muted-foreground hover:bg-accent/50 hover:text-foreground motion-safe:active:scale-[.97] ${focus}`;

function TopicMap({ topics }: { topics: Topics }) {
	const [selection, select] = useState<string | null>();
	const current = topics.find(t => t.id === selection) ?? topics[0];
	if (!current) return null;
	return (
		<>
			<div role="group" aria-label="Topics" className="my-5 flex gap-2 overflow-x-auto pb-2">
				{topics.map((topic, index) => (
					<button key={topic.id === null ? "unfiled" : `folder-${topic.id}`} type="button" aria-pressed={topic === current}
						onClick={() => select(topic.id)}
						className={`relative flex min-w-0 flex-[1_0_30%] cursor-pointer flex-col items-center rounded-2xl pb-3 pt-2 text-muted-foreground hover:text-foreground aria-pressed:bg-card aria-pressed:text-foreground motion-safe:active:scale-[.98] ${focus}`}>
						{index > 0 && <span aria-hidden className="absolute -left-2 top-[42%] w-2 border-t border-dashed border-muted-foreground" />}
						<Orbit index={index} />
						<span className="w-full truncate px-1 text-[clamp(12px,3cqw,15px)] font-medium" title={topic.name}>{topic.name}</span>
					</button>
				))}
			</div>
			<section aria-labelledby="topic-title">
				<div className="mb-3 flex items-center justify-between gap-3 text-muted-foreground">
					<h2 id="topic-title" className="min-w-0 break-words font-medium">{current.name}</h2>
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
	const bodyRef = useRef<HTMLDivElement>(null);
	const pathname = usePathname();
	const target = usePageSurfaceBoundary({ active: pathname === "/", viewKey: "/", bodyRef });
	const chrome = useSurfaceChromeStyle(target);
	const zeroKeys = useZeroKeys();
	const [setup, setSetup] = useState(false);
	return (
		<div className="relative h-dvh">
			<div className="lh-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />
			<div ref={bodyRef} className="absolute inset-0">
				<main className="absolute inset-x-0 bottom-0 top-13 flex flex-col overflow-y-auto font-ui text-base" data-testid="explore-home">
					<div className="@container mx-auto my-auto w-[90%] max-w-[620px] pb-20 pt-6">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<h1 className="text-[clamp(25px,6cqw,38px)] font-[550] leading-tight tracking-[-.045em]">Knowledge map</h1>
							<Link href="/chat/new" className={action}><PlusIcon aria-hidden className="size-4" />New topic</Link>
						</div>
						{failed && <p role="alert">Couldn’t load the map. <button className={action} onClick={refresh}>Retry</button></p>}
						{!failed && !topics && <p role="status">Loading…</p>}
						{topics && <TopicMap topics={topics} />}
					</div>
				</main>
				<SurfaceRegion target={target} />
			</div>
			<header style={chrome} className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-3 px-3 py-2">
				<div className="pointer-events-auto contents"><SidebarToggle /></div>
				<Hint label="Graph view" action="jump-graph">
					<Link href="/?view=graph" className={`lh-no-drag pointer-events-auto ml-auto ${action}`}><NetworkIcon aria-hidden className="size-4" />Graph</Link>
				</Hint>
			</header>
			{zeroKeys && <ProviderKeyAction onOpen={() => setSetup(true)} />}
			<SetupDialog open={setup} onClose={() => setSetup(false)} onDone={() => setSetup(false)} />
		</div>
	);
}
