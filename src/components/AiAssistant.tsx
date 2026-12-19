"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, LoaderCircle, Send, Sparkles, Trash2, X } from "lucide-react";
import { AiRobotAvatar } from "./AiRobotAvatar";
import { useLiveRefresh } from "./RealtimeProvider";
import type { AiWorkContext } from "@/lib/ai-work-context";
import { formatInTimezone } from "@/lib/timezone";
import { clampAiLauncher } from "@/lib/ai-launcher-position";

type Message = { role: "user" | "assistant"; content: string };
const suggestions = ["Innaiku enna work pending?", "Which follow-ups need attention first?", "Summarize my team's tasks and daily logs"];

export function AiAssistant() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [hint, setHint] = useState(true);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [work, setWork] = useState<AiWorkContext | null>(null);
  const [workError, setWorkError] = useState("");
  const launcher = useRef<HTMLButtonElement>(null);
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number; left: number; top: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);
  const sending = useRef(false);
  const loadWork = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch("/api/ai-assistant", { cache: "no-store", signal });
      const data = await response.json();
      if (response.status === 403) throw new Error("AI summary access is disabled. Ask your company owner to enable assistant · read in Team & Roles.");
      if (!response.ok) throw new Error(data.error || "Could not read your work summary.");
      if (!signal.aborted) { setWork(data); setWorkError(""); }
    } catch (failure) {
      if (!signal.aborted) setWorkError(failure instanceof Error ? failure.message : "Could not read your work summary.");
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => { if (!controller.signal.aborted) return loadWork(controller.signal); });
    return () => controller.abort();
  }, [loadWork]);
  useLiveRefresh(["follow-ups", "tasks", "daily-logs", "team"], loadWork);

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    const resize = () => setPosition(current => current ? clampAiLauncher(current, window.innerWidth, window.innerHeight) : null);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }, [messages, busy, error, open]);

  function close() { setOpen(false); launcher.current?.focus(); }
  const summary = work
    ? `${work.counts.followUpOverdue === null ? "Follow-ups unavailable" : `${work.counts.followUpOverdue} overdue follow-ups`}, ${work.counts.taskPending} pending tasks, ${work.counts.logPendingApproval} logs awaiting approval.`
    : "Checking your follow-ups, tasks and daily logs…";

  async function send(text = draft) {
    const question = text.trim();
    if (!question || question.length > 3000 || sending.current) return;
    sending.current = true;
    // Preserve complete user/assistant turns when limiting context.
    const history: Message[] = [...messages.slice(-14), { role: "user", content: question }];
    while (history.length > 1 && JSON.stringify(history).length > 48000) history.splice(0, 2);
    setMessages(history); setDraft(""); setBusy(true); setError("");
    const controller = new AbortController();
    pending.current = controller;
    try {
      const response = await fetch("/api/ai-assistant", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history, page: pathname }), signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok || typeof data.reply !== "string") throw new Error(data.error || "AI could not reply. Please try again.");
      setMessages([...history, { role: "assistant", content: data.reply }]);
    } catch (failure) {
      if (controller.signal.aborted) return;
      setMessages(history.slice(0, -1)); setDraft(question);
      setError(failure instanceof Error ? failure.message : "Connection failed. Please try again.");
    } finally {
      sending.current = false; setBusy(false); pending.current = null;
    }
  }

  return (
    <div className="fixed bottom-[calc(104px+env(safe-area-inset-bottom,0px))] right-4 z-40 sm:right-6 lg:bottom-16"
      style={!open && position ? { left: position.x, top: position.y, right: "auto", bottom: "auto" } : undefined}>
      {open && (
        <section id="oits-ai-chat" role="dialog" aria-modal="false" aria-labelledby="oits-ai-title"
          onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}
          className="absolute bottom-0 right-0 flex h-[min(560px,calc(100dvh-220px))] min-h-0 w-[min(380px,calc(100vw-32px))] flex-col overflow-hidden rounded-3xl border border-border bg-card text-card-foreground shadow-2xl lg:h-[min(560px,calc(100dvh-100px))]">
          <header className="flex shrink-0 items-center gap-3 border-b border-border bg-muted/50 px-4 py-3">
            <AiRobotAvatar className="h-11 w-11 shrink-0" />
            <div className="flex-1"><h2 id="oits-ai-title" className="text-sm font-bold">OITS AI</h2><p className="text-[11px] text-muted-foreground">Your work & team · Tamil / English</p></div>
            <button type="button" disabled={busy || !messages.length} onClick={() => { setMessages([]); setError(""); setDraft(""); input.current?.focus(); }} aria-label="New AI chat" title="New chat" className="rounded-lg p-2 hover:bg-muted disabled:opacity-30"><Trash2 size={16} /></button>
            <button type="button" onClick={close} aria-label="Minimize AI chat" className="rounded-lg p-2 hover:bg-muted"><ChevronDown size={19} /></button>
          </header>
          <div role="log" aria-label="AI conversation" aria-live="polite" className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
            <div className="space-y-3 rounded-2xl rounded-tl-sm bg-muted p-3 text-sm leading-relaxed">
              <p className="font-semibold">Your work at a glance</p>
              <p>{workError || summary}</p>
              {workError && <button type="button" onClick={() => void loadWork(new AbortController().signal)} className="text-xs font-semibold text-primary underline">Retry work summary</button>}
              {work && <>
                <div className="grid grid-cols-3 gap-2 text-center text-[11px] leading-snug">
                  <Link href="/follow-ups" className="rounded-xl bg-background p-2"><strong className="block text-lg">{work.counts.followUpToday ?? "—"}</strong>Today’s follow-ups</Link>
                  <Link href="/tasks" className="rounded-xl bg-background p-2"><strong className="block text-lg">{work.counts.taskOverdue}</strong>Overdue tasks</Link>
                  <Link href="/daily-logs" className="rounded-xl bg-background p-2"><strong className="block text-lg">{work.counts.logToday}</strong>Today’s logs</Link>
                </div>
                {work.records.overdueFollowUps[0] && <p className="break-words text-xs"><strong>Oldest overdue follow-up:</strong> {work.records.overdueFollowUps[0].title} · {work.records.overdueFollowUps[0].assignedTo.name}</p>}
                {!work.records.overdueFollowUps.length && work.records.upcomingFollowUps[0] && <p className="break-words text-xs"><strong>Next follow-up:</strong> {work.records.upcomingFollowUps[0].title} · {formatInTimezone(work.records.upcomingFollowUps[0].dueAt)}</p>}
                {work.records.pendingTasks[0] && <p className="break-words text-xs"><strong>Pending task:</strong> {work.records.pendingTasks[0].title} · {work.records.pendingTasks[0].assignee.name}</p>}
                <p className="text-[10px] text-muted-foreground">Your accessible team · Updated {formatInTimezone(work.generatedAt)} IST{workError ? " · Refresh failed; showing last summary" : ""}</p>
              </>}
            </div>
            {!messages.length && <div className="flex flex-col items-start gap-2">{suggestions.map(text => <button key={text} type="button" disabled={busy} onClick={() => void send(text)} className="rounded-xl border border-border px-3 py-2 text-left text-xs transition hover:bg-muted">{text}</button>)}</div>}
            {messages.map((message, index) => <div key={index} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}><div className={`max-w-[90%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2.5 text-sm leading-relaxed ${message.role === "user" ? "rounded-tr-sm bg-primary text-primary-foreground" : "rounded-tl-sm bg-muted"}`}><span className="sr-only">{message.role === "user" ? "You" : "OITS AI"}: </span>{message.content}</div></div>)}
            {busy && <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><LoaderCircle size={15} className="animate-spin motion-reduce:animate-none" />Thinking…</p>}
            {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">{error}</p>}
            <div ref={end} />
          </div>
          <form onSubmit={event => { event.preventDefault(); void send(); }} className="shrink-0 border-t border-border p-3">
            <div className="flex items-end gap-2 rounded-2xl border border-border bg-background p-2 focus-within:ring-2 focus-within:ring-ring">
              <textarea ref={input} value={draft} onChange={event => setDraft(event.target.value)} maxLength={3000} rows={2} aria-label="Message OITS AI" placeholder="Ask anything about your CRM…" className="max-h-24 min-h-10 flex-1 resize-none bg-transparent px-1 py-1 text-sm outline-none placeholder:text-muted-foreground" onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} />
              <button type="submit" disabled={busy || !draft.trim()} aria-label="Send AI message" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition hover:opacity-90 disabled:opacity-40"><Send size={16} /></button>
            </div>
            <p className="mt-2 text-center text-[10px] text-muted-foreground">Uses accessible follow-ups, tasks & logs · Read only</p>
          </form>
        </section>
      )}
      {!open && <>
        {hint && <div className="hidden sm:block absolute bottom-[76px] right-0 w-60 rounded-2xl rounded-br-sm border border-border bg-card p-3 pr-7 text-sm text-card-foreground shadow-lg">
          <button type="button" onClick={() => setHint(false)} aria-label="Dismiss AI greeting" className="absolute right-2 top-2 rounded p-1 text-muted-foreground hover:bg-muted"><X size={12} /></button>
          <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-primary"><Sparkles size={13} /> Your work update</p>
          <button type="button" onClick={() => { setOpen(true); setHint(false); }} className="text-left text-xs leading-relaxed">{workError || summary}<span className="mt-1 block text-[10px] text-muted-foreground">Your accessible team · Tap to review</span></button>
        </div>}
        <button ref={launcher} type="button"
          onPointerDown={event => {
            if (!event.isPrimary || event.button !== 0) return;
            const rect = event.currentTarget.getBoundingClientRect();
            suppressClick.current = false;
            drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            const current = drag.current;
            if (!current || current.pointerId !== event.pointerId) return;
            const dx = event.clientX - current.x, dy = event.clientY - current.y;
            if (!current.moved && Math.hypot(dx, dy) < 6) return;
            current.moved = true; suppressClick.current = true;
            setHint(false);
            setPosition(clampAiLauncher({ x: current.left + dx, y: current.top + dy }, window.innerWidth, window.innerHeight));
          }}
          onPointerUp={event => {
            if (drag.current?.pointerId !== event.pointerId) return;
            drag.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
          }}
          onPointerCancel={() => { drag.current = null; }}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={event => {
            const steps: Record<string, [number, number]> = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] };
            const step = steps[event.key];
            if (!step) return;
            event.preventDefault();
            const rect = event.currentTarget.getBoundingClientRect();
            setHint(false);
            setPosition(clampAiLauncher({ x: rect.left + step[0], y: rect.top + step[1] }, window.innerWidth, window.innerHeight));
          }}
          onClick={event => {
            if (suppressClick.current && event.detail !== 0) { suppressClick.current = false; return; }
            setOpen(true); setHint(false);
          }} aria-label="Open OITS AI assistant" aria-describedby="ai-move-help" aria-expanded={open} aria-controls="oits-ai-chat" title="Drag to move · Click to chat" className="group relative flex h-16 w-16 touch-none select-none cursor-grab items-center justify-center rounded-full bg-transparent active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
          <AiRobotAvatar className="h-[60px] w-[60px]" />
          <span className="absolute bottom-0 right-0 rounded-full border-2 border-card bg-primary px-1.5 py-0.5 text-[9px] font-bold text-primary-foreground">AI</span>
        </button>
        <span id="ai-move-help" className="sr-only">Drag to move, or use arrow keys when focused. Click or press Enter to open chat.</span>
      </>}
    </div>
  );
}
