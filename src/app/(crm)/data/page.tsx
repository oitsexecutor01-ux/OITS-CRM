"use client";
import { DashboardCalendar } from "@/components/DashboardCalendar";
import { WorkflowActions } from "@/components/WorkflowActions";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Phone, MessageSquare, Mail } from "lucide-react";
import { ClientProfileForm } from "@/components/ClientProfileForm";
import { useAuth } from "@/components/AppShell";
import { hasPermission } from "@/lib/rbac";
import { formatCurrency, formatDate } from "@/lib/utils";
import { profileContacts, primaryProfileContact, type ProfileContact } from "@/lib/profile-contact";
import { normalizePhone } from "@/lib/validators";

interface DataRow {
  id: string; ownerId: string; leadId: string | null; lead: { id: string } | null; createdAt: string;
  canManage: boolean;
  owner: { name: string }; company: { name: string; industry: string | null; city: string | null };
  payload: {
    service?: string; quotedAmount?: number | null; acceptedQuoteRef?: string | null; agreedScope?: string | null;
    contact?: ProfileContact | null;
    contacts?: ProfileContact[];
    primaryContactIndex?: number;
  };
}
export default function DataPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [records, setRecords] = useState<DataRow[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState<string | null>(null);
  const [contactChoices, setContactChoices] = useState<Record<string, number>>({});
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/data?${new URLSearchParams({ search })}`, { signal });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load data.");
      if (!signal?.aborted) { setRecords(json.records); setError(""); }
    } catch (error) {
      if (!signal?.aborted) setError(error instanceof Error ? error.message : "Unable to load data.");
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [search]);
  useEffect(() => { const controller = new AbortController(); void Promise.resolve().then(() => load(controller.signal)); return () => controller.abort(); }, [load]);
  const move = async (id: string) => {
    setMoving(id); setError("");
    try {
      const res = await fetch(`/api/data/${id}/to-lead`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to move data to Leads.");
      router.push("/leads");
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to move data."); }
    finally { setMoving(null); }
  };
  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-slate-900">Data</h1><p className="text-sm text-slate-500">Save company, service and location details, then send a record to Leads.</p></div>
      {user && hasPermission(user.role, "leads:write") && <ClientProfileForm destination="data" onSaved={() => { void load(); }} />}
    </div>
    <input aria-label="Search data" type="search" placeholder="Search company, contact, phone, email or service…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
      <p>{error}</p>
      <button type="button" onClick={() => { void load(); }} className="mt-2 font-semibold underline">Retry</button>
    </div>}
    {loading ? <p className="text-sm text-slate-500">Loading data…</p> : error && records.length === 0 ? null : records.length === 0 ? <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-slate-500">No data found. Add a data profile to get started.</p> :
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,22rem),1fr))] gap-4">{records.map((record) => {
        const people = profileContacts(record.payload);
        const contactIndex = contactChoices[record.id] ?? record.payload.primaryContactIndex ?? 0;
        const contact = people[contactIndex] || primaryProfileContact(record.payload);
        const phone = normalizePhone(contact?.phone || contact?.whatsappNumber);
        const whatsapp = normalizePhone(contact?.whatsappNumber || contact?.phone);
        const canCall = /^[1-9]\d{6,14}$/.test(phone);
        const canWhatsApp = /^[1-9]\d{6,14}$/.test(whatsapp);
        const email = contact?.email?.trim() || "";
        const canEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
        return <article key={record.id} className="@container min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div><h2 className="font-bold text-slate-900">{record.company.name}</h2><p className="text-xs text-slate-500">{[record.company.industry, record.company.city].filter(Boolean).join(" · ")}</p></div>
        <p className="text-sm font-semibold text-indigo-700">{record.payload.service}</p>
        <p className="text-sm">{formatCurrency(record.payload.quotedAmount)}{record.payload.acceptedQuoteRef ? ` · ${record.payload.acceptedQuoteRef}` : ""}</p>
        {record.payload.agreedScope && <p className="whitespace-pre-wrap text-xs text-slate-600">{record.payload.agreedScope}</p>}
        <p className="text-xs text-slate-500">{record.owner.name} · {formatDate(record.createdAt)}</p>
        {people.length > 1 ? <label className="block text-xs font-semibold text-slate-600">Contact actions · {people.length} people
          <select aria-label={`Contact actions for ${record.company.name}`} value={contactIndex} onChange={e => setContactChoices(current => ({ ...current, [record.id]: Number(e.target.value) }))} className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-xs font-normal">{people.map((person, index) => <option key={index} value={index}>{person.name}{person.jobTitle ? ` · ${person.jobTitle}` : ""}{index === (record.payload.primaryContactIndex ?? 0) ? " · Primary" : ""}</option>)}</select>
        </label> : contact?.name && <p className="text-xs text-slate-600">{contact.name}{contact.jobTitle ? ` · ${contact.jobTitle}` : ""}</p>}
        <div className="grid grid-cols-[0.8fr_1.15fr_0.8fr_1.3fr] items-center gap-1.5 whitespace-nowrap [&>*]:min-w-0 [&>*]:justify-center [&>*]:text-[11px] [&_svg]:hidden @min-[22rem]:[&_svg]:block">
          <a href={canCall ? `tel:+${phone}` : undefined} aria-disabled={!canCall}
            aria-label={`Call ${contact?.name || record.company.name}`}
            title={canCall ? `Call +${phone}` : "No valid contact number saved"}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-1.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
            <Phone className="h-3.5 w-3.5" /> Call
          </a>
          <a href={canWhatsApp ? `https://wa.me/${whatsapp}` : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!canWhatsApp}
            aria-label={`WhatsApp ${contact?.name || record.company.name}`}
            title={canWhatsApp ? `WhatsApp +${whatsapp}` : "No valid WhatsApp or contact number saved"}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-1.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
            <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
          </a>
          <a href={canEmail ? `mailto:${encodeURIComponent(email)}` : undefined} aria-disabled={!canEmail}
            aria-label={`Email ${contact?.name || record.company.name}`}
            title={canEmail ? `Email ${email}` : "No valid email address saved"}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-1.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
            <Mail className="h-3.5 w-3.5" /> Email
          </a>
        {record.lead ? <Link className="inline-flex h-8 items-center rounded-lg border border-indigo-200 bg-indigo-50 px-1.5 font-semibold text-indigo-600" href="/leads">View Lead →</Link> : record.leadId ? <span className="text-center text-xs text-slate-500">Moved to Leads</span> : record.canManage && <button type="button" disabled={moving !== null} onClick={() => { void move(record.id); }} className="inline-flex h-8 items-center rounded-lg bg-indigo-600 px-1.5 text-xs font-semibold text-white disabled:opacity-50">{moving === record.id ? "Moving…" : "Go to Lead →"}</button>}
        </div>
        {!record.leadId && <WorkflowActions step="DATA" recordId={record.id} />}
        {!canCall && !canWhatsApp && <p className="text-xs text-slate-400">No contact number saved.</p>}
      </article>;
      })}</div>}
    <DashboardCalendar step="DATA" />
  </div>;
}
