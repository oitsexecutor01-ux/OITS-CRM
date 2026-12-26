"use client";

import { useCallback, useEffect, useState } from "react";
import { LifeBuoy, Send } from "lucide-react";
import type { SupportTicketInput } from "@/lib/support-tickets";

type Ticket = SupportTicketInput & { id: string; createdAt: string; viewedAt: string | null };

export default function HelpCenterPage() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [category, setCategory] = useState<SupportTicketInput["category"]>("COMPLAINT");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch("/api/support-tickets", { cache: "no-store", signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load your tickets.");
      if (!signal?.aborted) setTickets(data.tickets);
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : "Could not load your tickets.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useEffect(() => { const controller = new AbortController(); void Promise.resolve().then(() => load(controller.signal)); return () => controller.abort(); }, [load]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/support-tickets", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, subject, message }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not submit your ticket.");
      setTickets(current => [data.ticket, ...current].slice(0, 50));
      setSubject(""); setMessage("");
      setNotice("Ticket sent to Platform Admin.");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not submit your ticket.");
    } finally { setSaving(false); }
  }

  return <main className="mx-auto max-w-4xl space-y-6">
    <header><div className="flex items-center gap-3"><LifeBuoy className="h-7 w-7 text-indigo-600" /><h1 className="text-2xl font-bold text-slate-900">Help Center</h1></div><p className="mt-2 text-sm text-slate-600">Raise a complaint or share a suggestion with the OITS team.</p></header>
    <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">Raise a ticket</h2>
      <label className="block text-sm font-medium text-slate-700">Type<select value={category} onChange={event => setCategory(event.target.value as SupportTicketInput["category"])} disabled={saving} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2"><option value="COMPLAINT">Complaint</option><option value="SUGGESTION">Suggestion or idea</option></select></label>
      <label className="block text-sm font-medium text-slate-700">Subject<input value={subject} onChange={event => setSubject(event.target.value)} disabled={saving} required minLength={3} maxLength={160} placeholder="What is this about?" className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2" /></label>
      <label className="block text-sm font-medium text-slate-700">Details<textarea value={message} onChange={event => setMessage(event.target.value)} disabled={saving} required minLength={10} maxLength={5000} rows={5} placeholder="Tell us what happened or describe your idea…" className="mt-1 block w-full resize-y rounded-xl border border-slate-300 px-3 py-2" /></label>
      <button disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Send size={16} />{saving ? "Sending…" : "Submit ticket"}</button>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
    </form>
    <section className="space-y-3"><h2 className="text-lg font-semibold text-slate-900">Your recent tickets</h2>{loading ? <p className="text-sm text-slate-500">Loading tickets…</p> : tickets.length ? tickets.map(ticket => <article key={ticket.id} className="rounded-2xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-slate-900">{ticket.subject}</h3><span className="text-xs text-slate-500">{new Date(ticket.createdAt).toLocaleString()}</span></div><p className="mt-1 text-xs font-medium text-indigo-700">{ticket.category === "COMPLAINT" ? "Complaint" : "Suggestion or idea"} · {ticket.viewedAt ? "Seen by Platform Admin" : "Sent"}</p><p className="mt-3 whitespace-pre-wrap break-words text-sm text-slate-700">{ticket.message}</p></article>) : <p className="text-sm text-slate-500">No tickets yet.</p>}</section>
  </main>;
}
