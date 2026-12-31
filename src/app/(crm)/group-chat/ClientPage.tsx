"use client";

import { useLiveRefresh, useRealtimeConnected } from "@/components/RealtimeProvider";

import { chatMessagePreview } from "@/lib/follow-up-chat-event";
import { PageHelp } from "@/components/PageHelp";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, MessageCircle, MessagesSquare, Search, Users, X } from "lucide-react";
import { useAuth } from "@/components/AppShell";
import { ChatCallButtons } from "@/components/ChatCalls";
import { ChatThread } from "@/components/ChatThread";
import { isChatFounder } from "@/lib/chat-access";
import { roleDisplayName } from "@/lib/organization";
import type { ChatDirectory } from "@/lib/chat-types";

export default function GroupChatPage() {
  return (
    <Suspense fallback={<div className="h-[calc(100dvh-14rem)] min-h-[480px] animate-pulse rounded-2xl border border-slate-200 bg-white" />}>
      <GroupChatPageContent />
    </Suspense>
  );
}

function GroupChatPageContent() {
  const params = useSearchParams();
  const requestedChannel = params.get("channel") || "";
  const { user } = useAuth();
  const realtime = useRealtimeConnected();
  const [directory, setDirectory] = useState<ChatDirectory | null>(null);
  const [tab, setTab] = useState<"groups" | "personal">("groups");
  const [selection, setChannel] = useState(() => ({ requested: requestedChannel, value: requestedChannel }));
  const channel = selection.requested === requestedChannel ? selection.value : requestedChannel;
  const [search, setSearch] = useState("");
  const [showMembers, setShowMembers] = useState(false);
  const [error, setError] = useState("");
  const fetching = useRef(false);
  const load = useCallback(async (signal?: AbortSignal) => {
    if (signal?.aborted || fetching.current) return;
    fetching.current = true;
    try {
      const response = await fetch("/api/chat", { cache: "no-store", signal });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to load chats.");
      if (!signal?.aborted) { setDirectory(data); setError(""); }
    } catch (error) { if (!signal?.aborted) setError(error instanceof Error ? error.message : "Unable to load chats."); }
    finally { fetching.current = false; }
  }, []);
  useLiveRefresh(["chat", "team"], signal => load(signal), true, true);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => load(controller.signal));
    return () => { controller.abort(); };
  }, [load]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setInterval> | undefined;
    const stopPolling = () => {
      if (timer !== undefined) { clearInterval(timer); timer = undefined; }
    };
    const startPolling = () => {
      stopPolling();
      if (realtime || document.hidden) return;
      timer = setInterval(() => {
        if (document.hidden || realtime) { stopPolling(); return; }
        void load(controller.signal);
      }, 20_000);
    };
    startPolling();
    const refresh = () => {
      if (document.hidden) { stopPolling(); return; }
      void load(controller.signal);
      startPolling();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => { controller.abort(); stopPolling(); document.removeEventListener("visibilitychange", refresh); };
  }, [load, realtime]);

  const group = directory?.groups.find(group => group.id === channel);
  const person = directory?.contacts.find(contact => contact.channel === channel);
  const selected = group || person;
  const entries = tab === "groups" ? directory?.groups.map(group => ({ channel: group.id, name: group.name, detail: `${group.members.length} members · Auto-managed` }))
    : directory?.contacts.map(contact => ({ channel: contact.channel, name: contact.name, detail: `${roleDisplayName(contact)}${contact.onLeave ? " · On Leave" : ""}` }));
  const filtered = entries?.filter(entry => `${entry.name} ${entry.detail}`.toLowerCase().includes(search.toLowerCase()));
  const sections = group ? [
    { label: "Founder", members: group.members.filter(isChatFounder) },
    ...[...new Set(group.members.filter(member => !isChatFounder(member)).map(member => member.level))].sort((a, b) => a - b)
      .map(level => ({ label: `Level ${level}`, members: group.members.filter(member => !isChatFounder(member) && member.level === level) })),
  ].filter(section => section.members.length) : [];

  function open(channel: string) { setChannel({ requested: requestedChannel, value: channel }); setShowMembers(false); }

  return <div className="space-y-4">
    <div><h1 className="text-2xl font-bold text-slate-900">Group Chat<PageHelp page="group-chat" /></h1><p className="mt-1 text-sm text-slate-500">Your department conversations and personal messages.</p></div>
    {error && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error} <button onClick={() => void load()} className="font-semibold underline">Retry</button></div>}
    <div className="flex h-[calc(100dvh-14rem)] min-h-[480px] overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <aside aria-label="Chat list" className={`${channel ? "hidden md:flex" : "flex"} w-full shrink-0 flex-col border-r border-slate-200 md:w-72 xl:w-80`}>
        <div className="border-b border-slate-200 p-4">
          <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            {(["groups", "personal"] as const).map(value => <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${tab === value ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500"}`}>{value === "groups" ? "Groups" : "Personal"}</button>)}
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3"><Search className="h-4 w-4 shrink-0 text-slate-400" /><input aria-label="Search chats" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search chats…" className="w-full min-w-0 bg-transparent py-2.5 text-sm outline-none" /></label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {!directory && !error && <p className="p-4 text-sm text-slate-500">Loading chats…</p>}
          {directory && !filtered?.length && <p className="p-4 text-sm text-slate-500">{search ? "No matching chats." : tab === "groups" ? (user?.isOwner ? "No company departments yet. Add staff with a department in Team & Roles to create a group." : "No department assigned. Ask your manager to update your team details.") : "No other group members yet."}</p>}
          {filtered?.map(entry => {
            const summary = directory?.summaries.find(summary => summary.channel === entry.channel);
            return <button key={entry.channel} type="button" onClick={() => open(entry.channel)} className={`mb-1 flex w-full gap-3 rounded-xl p-3 text-left ${channel === entry.channel ? "bg-indigo-50" : "hover:bg-slate-50"}`}>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600">{tab === "groups" ? <Users className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}</span>
              <span className="min-w-0 flex-1"><span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold text-slate-900">{entry.name}</span>{!!summary?.unread && <span aria-label={`${summary.unread} unread messages`} className="rounded-full bg-indigo-600 px-1.5 py-0.5 text-[10px] text-white">{summary.unread > 99 ? "99+" : summary.unread}</span>}</span>
                <span className="mt-0.5 block truncate text-xs text-slate-500">{summary?.latest ? chatMessagePreview(summary.latest, user?.id) : entry.detail}</span></span>
            </button>;
          })}
        </div>
        <p className="border-t border-slate-200 p-3 text-xs text-slate-500">Department members update automatically. Company owner belongs to every company group.</p>
      </aside>
      <section aria-label="Conversation" className={`${channel ? "flex" : "hidden md:flex"} relative min-w-0 flex-1 flex-col`}>
        {selected && user ? <>
          <header className="flex min-h-20 items-center justify-between gap-2 border-b border-slate-200 px-3 py-4 sm:px-5">
            <div className="flex min-w-0 items-center gap-2"><button type="button" aria-label="Back to chats" onClick={() => open("")} className="rounded-lg p-2 text-slate-600 md:hidden"><ArrowLeft className="h-5 w-5" /></button><div className="min-w-0"><h2 className="truncate font-semibold text-slate-900">{selected.name}</h2><p className="text-xs text-slate-500">{group ? `${group.members.length} members · Department group` : "Personal message · Only you and this member"}</p></div></div>
            <ChatCallButtons channel={channel} />
            {group && <button type="button" onClick={() => setShowMembers(value => !value)} aria-expanded={showMembers} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-600"><Users className="h-4 w-4" />Members</button>}
          </header>
          <ChatThread key={channel} channel={channel} userId={user.id} onSent={() => void load()} />
        </> : <div className="flex flex-1 flex-col items-center justify-center p-6 text-center"><MessagesSquare className="mb-4 h-12 w-12 text-indigo-300" /><p className="font-semibold text-slate-700">{channel ? "This chat is no longer available" : "Select a conversation"}</p><p className="mt-1 max-w-xs text-sm text-slate-500">Open a department group or choose a member in Personal to start chatting.</p></div>}
        {group && showMembers && <aside aria-label="Group members" className="absolute inset-y-0 right-0 z-10 flex w-full max-w-sm flex-col border-l border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-200 p-4"><h3 className="font-semibold text-slate-900">Members · {group.members.length}</h3><button type="button" aria-label="Close members" onClick={() => setShowMembers(false)} className="rounded-lg p-2 text-slate-500"><X className="h-4 w-4" /></button></div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">{sections.map(section => <div key={section.label} className="mb-5"><h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-indigo-600">{section.label}</h4>{section.members.map(member => <div key={member.id} className="flex items-center justify-between gap-2 border-b border-slate-100 py-3"><div className="min-w-0"><p className="break-words text-sm font-semibold text-slate-800">{member.name}{member.id === user?.id ? " (You)" : ""}{member.onLeave && <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">On Leave</span>}</p><p className="text-xs text-slate-500">{roleDisplayName(member)}</p></div>{member.id !== user?.id && <button type="button" aria-label={`Message ${member.name}`} onClick={() => { const target = directory?.contacts.find(contact => contact.id === member.id); if (target) { setTab("personal"); open(target.channel); } }} className="rounded-lg bg-indigo-50 p-2 text-indigo-600"><MessageCircle className="h-4 w-4" /></button>}</div>)}</div>)}</div>
        </aside>}
      </section>
    </div>
  </div>;
}
