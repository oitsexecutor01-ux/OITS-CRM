"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LifeBuoy, LogOut, RefreshCw, ShieldCheck } from "lucide-react";

type Ticket = {
  id: string; category: string; subject: string; message: string; createdAt: string; viewedAt: string | null;
  organization: { name: string }; createdBy: { name: string; email: string };
};

export function TicketsPanel({ email }: { email: string }) {
  const router = useRouter();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [unread, setUnread] = useState(0);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (requestedPage = 1, signal?: AbortSignal) => {
    try {
      if (requestedPage > 1) setLoadingMore(true);
      const response = await fetch(`/api/platform-admin/tickets?page=${requestedPage}`, { cache: "no-store", signal });
      if (response.status === 401) { router.replace("/platform-admin/login"); return; }
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load tickets.");
      if (!signal?.aborted) {
        setTickets(current => requestedPage === 1 ? data.tickets : [...current, ...data.tickets]);
        setUnread(data.unread); setTotal(data.total); setPage(requestedPage); setError("");
      }
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : "Could not load tickets.");
    } finally { if (!signal?.aborted) { setLoading(false); setLoadingMore(false); } }
  }, [router]);
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => load(1, controller.signal));
    const timer = window.setInterval(() => {
      void fetch("/api/platform-admin/tickets?summary=1", { cache: "no-store" })
        .then(response => response.ok ? response.json() : null)
        .then(data => { if (!controller.signal.aborted && data) setUnread(data.unread || 0); })
        .catch(() => {});
    }, 30000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [load]);

  async function openTicket(ticket: Ticket) {
    setSelected(current => current === ticket.id ? null : ticket.id);
    if (ticket.viewedAt) return;
    try {
      const response = await fetch("/api/platform-admin/tickets", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: ticket.id }) });
      if (!response.ok) throw new Error("Could not mark ticket as seen.");
      setTickets(current => current.map(item => item.id === ticket.id ? { ...item, viewedAt: new Date().toISOString() } : item));
      setUnread(current => Math.max(0, current - 1));
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not mark ticket as seen."); }
  }

  return <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5"><div><p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">Platform Admin</p><h1 className="flex items-center gap-2 text-2xl font-bold"><LifeBuoy size={24} />Tickets</h1><p className="mt-1 text-xs text-muted-foreground">{email}</p></div><div className="flex flex-wrap gap-2"><Link href="/platform-admin" className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm"><ShieldCheck size={16} />Dashboard</Link><button type="button" onClick={() => void load()} className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm"><RefreshCw size={16} />Refresh</button><button type="button" onClick={async () => { await fetch("/api/platform-admin/logout", { method: "POST" }); router.replace("/platform-admin/login"); }} className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm"><LogOut size={16} />Sign out</button></div></header>
    <section className="rounded-2xl border border-border bg-card p-5"><h2 className="text-lg font-semibold">Tickets <span className="ml-2 rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{unread} new</span></h2><p className="mt-1 text-sm text-muted-foreground">Complaints and ideas from CRM users. Open a ticket to mark it as seen.</p></section>
    {error && <p role="alert" className="rounded-xl bg-red-500/10 p-3 text-sm text-red-700">{error}</p>}
    {loading ? <p className="text-sm text-muted-foreground">Loading tickets…</p> : tickets.length ? <section className="space-y-3" aria-label="User tickets">{tickets.map(ticket => <article key={ticket.id} className="overflow-hidden rounded-2xl border border-border bg-card"><button type="button" onClick={() => void openTicket(ticket)} aria-expanded={selected === ticket.id} className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left hover:bg-secondary/40"><span><span className="font-semibold">{ticket.subject}</span><span className="mt-1 block text-xs text-muted-foreground">{ticket.organization.name} · {ticket.createdBy.name} · {new Date(ticket.createdAt).toLocaleString()}</span></span><span className="text-xs font-semibold text-primary">{ticket.viewedAt ? "Seen" : "New"} · {ticket.category === "COMPLAINT" ? "Complaint" : "Suggestion"}</span></button>{selected === ticket.id && <div className="space-y-2 border-t border-border p-4 text-sm"><p className="text-muted-foreground">From {ticket.createdBy.name} ({ticket.createdBy.email}) at {ticket.organization.name}</p><p className="whitespace-pre-wrap break-words">{ticket.message}</p></div>}</article>)}{tickets.length < total && <button type="button" disabled={loadingMore} onClick={() => void load(page + 1)} className="rounded-xl border border-border bg-card px-4 py-2 text-sm font-medium disabled:opacity-50">{loadingMore ? "Loading…" : "Load more tickets"}</button>}</section> : <p className="text-sm text-muted-foreground">No tickets yet.</p>}
  </main>;
}
