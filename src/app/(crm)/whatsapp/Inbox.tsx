"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MessageSquare, Plus, RefreshCw, Search, Settings, Wifi, WifiOff } from "lucide-react";
import { useAuth } from "@/components/AppShell";
import { useLiveRefresh, useRealtimeConnected } from "@/components/RealtimeProvider";
import { CustomerPanel } from "./CustomerPanel";
import { NewChat, ConnectionSettings } from "./Dialogs";
import { emptyDraft, Thread, type Draft } from "./Thread";
import { api, badge, button, displayDate, ErrorNotice, field, primary, recordLabels, type ConversationList, type Detail } from "./shared";

const filters = { all: "All", unread: "Unread", unassigned: "Unassigned", mine: "Mine" } as const;
type Filter = keyof typeof filters;
const blank: ConversationList = { conversations: [], connections: [], nextCursor: null };

export default function Inbox() {
  const { user } = useAuth();
  const connected = useRealtimeConnected();
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [list, setList] = useState<ConversationList>(blank);
  const [listLoading, setListLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [listError, setListError] = useState("");
  const [id, setId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [pane, setPane] = useState<"list" | "thread" | "customer">("list");
  const [dialog, setDialog] = useState<"new" | "settings" | "connect" | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const listRequest = useRef(0);
  const detailRequest = useRef(0);
  const selected = useRef<string | null>(null);
  const pages = useRef(1);
  const canManage = user?.isOwner || user?.role === "FOUNDER_ADMIN";

  const loadList = useCallback(async (signal?: AbortSignal, pageCount = pages.current) => {
    const request = ++listRequest.current;
    try {
      const params = new URLSearchParams({ filter, search });
      let data = await api<ConversationList>(`/conversations?${params}`, { signal });
      for (let page = 1; page < pageCount && data.nextCursor && request === listRequest.current && !signal?.aborted; page++) {
        params.set("cursor", data.nextCursor);
        const next = await api<ConversationList>(`/conversations?${params}`, { signal });
        data = { ...next, conversations: [...new Map([...data.conversations, ...next.conversations].map(row => [row.id, row])).values()] };
      }
      if (request === listRequest.current && !signal?.aborted) {
        pages.current = pageCount;
        setList(data);
        setListError("");
      }
    } catch (failure) {
      if (request === listRequest.current && !signal?.aborted) setListError((failure as Error).message);
    } finally {
      if (request === listRequest.current && !signal?.aborted) setListLoading(false);
    }
  }, [filter, search]);

  const loadDetail = useCallback(async (signal?: AbortSignal) => {
    if (!id || selected.current !== id) return;
    const request = ++detailRequest.current;
    try {
      const data = await api<Detail>(`/conversations/${id}`, { signal });
      if (request === detailRequest.current && !signal?.aborted) { setDetail(data); setDetailError(""); }
    } catch (failure) {
      if (request === detailRequest.current && !signal?.aborted) setDetailError((failure as Error).message);
    }
  }, [id]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void loadList(controller.signal, 1), search ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [loadList, search]);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadDetail(controller.signal));
    return () => controller.abort();
  }, [loadDetail]);
  useLiveRefresh(["whatsapp"], signal => Promise.all([loadList(signal), loadDetail(signal)]), true, true);

  const current = detail?.conversation.id === id ? detail : null;
  const readThrough = current?.readThroughId;
  useEffect(() => {
    if (!id || !readThrough || pane === "list") return;
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    function markRead() {
      if (document.hidden || controller.signal.aborted) return;
      void api<{ changed: boolean }>(`/conversations/${id}/read`, { data: { throughMessageId: readThrough }, signal: controller.signal })
        .then(result => { if (result.changed && !controller.signal.aborted) void loadList(controller.signal); })
        .catch(() => { if (!controller.signal.aborted) retry = setTimeout(markRead, 15000); });
    }
    markRead();
    document.addEventListener("visibilitychange", markRead);
    return () => {
      controller.abort();
      clearTimeout(retry);
      document.removeEventListener("visibilitychange", markRead);
    };
  }, [id, loadList, pane, readThrough]);

  function refresh() { void loadList(); void loadDetail(); }
  async function refreshInbox() {
    setRefreshing(true);
    try { await Promise.all([loadList(), loadDetail()]); }
    finally { setRefreshing(false); }
  }
  function open(conversationId: string) {
    if (conversationId !== selected.current) {
      selected.current = conversationId;
      detailRequest.current++;
      setDetailError("");
      setDetail(null);
      setId(conversationId);
    }
    setPane("thread");
  }

  return <section className="mx-auto grid max-w-[1600px] gap-4" aria-label="WhatsApp Shared Inbox">
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="flex items-center gap-2 text-xl font-bold sm:text-2xl">
          <MessageSquare size={23} className="shrink-0 text-[#2c956a]" aria-hidden="true" /> WhatsApp Shared Inbox
        </h1>
        <p className="text-xs text-muted-foreground">Receive and reply to customer WhatsApp messages directly inside OITS CRM.</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`inline-flex items-center gap-1.5 px-2 text-xs font-medium ${connected ? "text-emerald-700 dark:text-emerald-300" : "text-amber-700 dark:text-amber-300"}`} title={connected ? "Receiving live updates" : "Checking for updates periodically"}>
          {connected ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}{connected ? "Live" : "Polling"}
        </span>
        <button type="button" className={button} onClick={() => void refreshInbox()} disabled={refreshing}><RefreshCw size={14} className={refreshing ? "motion-safe:animate-spin" : undefined} /> {refreshing ? "Refreshing…" : "Refresh"}</button>
        <button type="button" className={primary} onClick={() => setDialog("new")}><Plus size={14} /> New Chat</button>
        {canManage && <button type="button" className={button} onClick={() => setDialog("connect")}><Plus size={14} /> Connect Business Number</button>}
        {canManage && <button type="button" className={button} onClick={() => setDialog("settings")}><Settings size={14} /> Connection Settings</button>}
      </div>
    </header>
    <div className="grid h-[max(530px,calc(100dvh-10rem))] min-w-0 overflow-hidden rounded-2xl border border-border bg-card text-card-foreground lg:grid-cols-[minmax(225px,1fr)_minmax(0,2fr)] xl:grid-cols-[minmax(245px,1fr)_minmax(0,2fr)_minmax(225px,1fr)]">
      <aside aria-label="Conversations" className={`${pane === "list" ? "flex" : "hidden lg:flex"} min-h-0 min-w-0 flex-col border-border lg:border-r`}>
        <div className="grid gap-2 border-b border-border p-3">
          <label className="relative block">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input className={`${field} h-[42px] pl-9`} aria-label="Search conversations" type="search" placeholder="Name, phone or message…"
              maxLength={120} value={search} onChange={event => { listRequest.current++; pages.current = 1; setListLoading(true); setSearch(event.target.value); }} />
          </label>
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1" role="group" aria-label="Conversation filters">
            {Object.entries(filters).map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value}
              className={`rounded-lg px-0.5 py-1 text-xs font-medium ${filter === value ? "bg-card text-card-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => {
                if (filter === value) return;
                listRequest.current++; pages.current = 1; setListLoading(true); setFilter(value as Filter);
              }}>{label}</button>)}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <ErrorNotice message={listError} />
          {listLoading && <p className="p-3 text-sm text-muted-foreground">Loading conversations…</p>}
          {!listLoading && !listError && !list.conversations.length && <p className="p-4 text-sm text-muted-foreground">No matching conversations.</p>}
          {!listLoading && list.conversations.map(row => <button type="button" key={row.id} onClick={() => open(row.id)}
            aria-current={row.id === id ? "true" : undefined}
            className={`grid w-full min-w-0 gap-1.5 border-b border-border px-3 py-3 text-left hover:bg-muted ${row.id === id ? "bg-primary/10" : ""}`}>
            <span className="flex w-full min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{row.senderName || `+${row.phone}`}</span>
              {row.unread > 0 && <span className="rounded-full bg-primary px-1.5 py-0.5 text-[11px] text-primary-foreground" aria-label={`${row.unread} unread messages`}>{row.unread}</span>}
              <time className="shrink-0 text-[10px] text-muted-foreground" dateTime={row.lastMessageAt}>{displayDate(row.lastMessageAt)}</time>
            </span>
            {row.senderName && <span className="text-xs text-muted-foreground">+{row.phone}</span>}
            <span className="truncate text-xs text-muted-foreground">{row.lastMessagePreview || "New conversation"}</span>
            <span className="flex flex-wrap gap-1">
              <span className={`${badge} max-w-full truncate`}>{row.ownerName || "Unassigned"}</span>
              {row.linkedRecordType && <span className={badge}>{recordLabels[row.linkedRecordType]}</span>}
              {row.optedOut && <span className={`${badge} bg-red-500/10`}>Opted out</span>}
            </span>
          </button>)}
          {list.nextCursor && !listLoading && <button type="button" className={`${button} m-3`} onClick={() => void loadList(undefined, pages.current + 1)}>Load more</button>}
        </div>
      </aside>
      <main aria-label="Conversation" className={`${pane === "thread" ? "flex" : pane === "customer" ? "hidden xl:flex" : "hidden lg:flex"} min-h-0 min-w-0 flex-col`}>
        {current && id ? <Thread key={id} detail={current} draft={drafts[id] ?? emptyDraft} setDraft={value => setDrafts(previous => ({ ...previous, [id]: value }))}
          clearDraft={requestId => setDrafts(previous => previous[id]?.requestId === requestId ? { ...previous, [id]: emptyDraft } : previous)}
          sent={refresh} back={() => setPane("list")} customer={() => setPane("customer")} />
          : <div className="m-auto grid max-w-md justify-items-center gap-2 p-4 text-center text-sm text-muted-foreground">
            <MessageSquare size={36} className="opacity-40" aria-hidden="true" /><ErrorNotice message={detailError} />
            {detailError ? <button className={button} onClick={refresh}>Try again</button>
              : id ? <p>Loading conversation…</p> : <div>
                <p className="font-medium text-card-foreground">Select a conversation</p>
                <p className="text-xs">Choose a WhatsApp thread on the left to view messages and reply.</p>
              </div>}
            {id && <button className={`${button} lg:hidden`} onClick={() => setPane("list")}>Back to conversations</button>}
          </div>}
      </main>
      <aside aria-label="Customer details" className={`${pane === "customer" ? "block lg:col-start-2 xl:col-start-auto" : "hidden xl:block"} min-h-0 min-w-0 overflow-y-auto border-border xl:border-l`}>
        {current ? <CustomerPanel key={current.conversation.id} detail={current} changed={refresh} back={() => setPane("thread")} />
          : <p className="hidden p-4 text-xs text-muted-foreground xl:block">Customer details and linking appear here.</p>}
      </aside>
    </div>
    {dialog === "new" && <NewChat connections={list.connections} connectionError={listError} loading={listLoading}
      canStartLocalSandbox={process.env.NODE_ENV === "development" && (Boolean(canManage) || user?.orgRole === "GENERAL_MANAGER")}
      setupConnection={canManage ? () => setDialog("connect") : undefined} close={() => setDialog(null)}
      opened={conversationId => { setDialog(null); open(conversationId); void loadList(); }} />}
    {canManage && (dialog === "settings" || dialog === "connect") &&
      <ConnectionSettings showFormFirst={dialog === "connect"} close={() => setDialog(null)} changed={refresh} />}
  </section>;
}
