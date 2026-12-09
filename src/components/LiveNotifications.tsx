"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { useLiveRefresh, useRealtimeConnected } from "./RealtimeProvider";

export function LiveNotifications() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<{ href: string; label: string; count: number }[]>([]);
  const [error, setError] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const connected = useRealtimeConnected();
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/notifications", { cache: "no-store", signal });
      if (!response.ok) throw new Error("Unable to load updates.");
      const data = await response.json();
      if (!signal?.aborted) { setItems(data.items); setError(""); }
    } catch { if (!signal?.aborted) setError("Unable to load updates. Try again shortly."); }
  }, []);
  useLiveRefresh(["chat", "tasks", "daily-logs", "reminders", "follow-ups", "team"], load);
  useEffect(() => { const controller = new AbortController(); void Promise.resolve().then(() => load(controller.signal)); return () => controller.abort(); }, [load]);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", close); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, [open]);
  const count = items.reduce((sum, item) => sum + item.count, 0);
  return <div className="relative ml-3" ref={root}>
    <button type="button" aria-label={`Updates: ${count} items need attention`} aria-expanded={open} aria-controls="live-updates" onClick={() => { setOpen(value => !value); void load(); }} className="relative rounded-xl border border-border bg-card p-2.5 text-card-foreground">
      <Bell className="h-5 w-5" />{count > 0 && <span className="absolute -right-1 -top-1 min-w-4 rounded-full bg-destructive px-1 text-[10px] font-bold text-white">{count > 99 ? "99+" : count}</span>}
    </button>
    {open && <div id="live-updates" className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-border bg-card p-3 text-card-foreground shadow-xl">
      <p className="px-2 text-sm font-semibold">Updates</p><p className="mb-2 px-2 text-xs text-muted-foreground">{connected ? "Live updates connected" : "Automatically checking for updates"}</p>
      {error && <p role="alert" className="p-2 text-xs text-destructive">{error}</p>}
      {items.map(item => <Link key={item.href} href={item.href} onClick={() => setOpen(false)} className="flex items-center justify-between gap-3 rounded-xl px-2 py-3 text-sm hover:bg-muted"><span>{item.label}</span><span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{item.count}</span></Link>)}
      {!error && items.length > 0 && count === 0 && <p className="p-2 text-xs text-muted-foreground">You’re all caught up.</p>}
    </div>}
  </div>;
}
