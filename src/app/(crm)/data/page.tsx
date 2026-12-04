"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClientProfileForm } from "@/components/ClientProfileForm";
import { useAuth } from "@/components/AppShell";
import { hasPermission } from "@/lib/rbac";
import { canEditWork } from "@/lib/work-permissions";
import { formatCurrency, formatDate } from "@/lib/utils";

interface DataRow {
  id: string; ownerId: string; leadId: string | null; lead: { id: string } | null; createdAt: string;
  owner: { name: string }; company: { name: string; industry: string | null; city: string | null };
  payload: { service?: string; quotedAmount?: number | null; acceptedQuoteRef?: string | null; agreedScope?: string | null };
}
export default function DataPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [records, setRecords] = useState<DataRow[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [moving, setMoving] = useState<string | null>(null);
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
    <input aria-label="Search data" placeholder="Search company…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
      <p>{error}</p>
      <button type="button" onClick={() => { void load(); }} className="mt-2 font-semibold underline">Retry</button>
    </div>}
    {loading ? <p className="text-sm text-slate-500">Loading data…</p> : error && records.length === 0 ? null : records.length === 0 ? <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-slate-500">No data found. Add a data profile to get started.</p> :
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{records.map((record) => <article key={record.id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div><h2 className="font-bold text-slate-900">{record.company.name}</h2><p className="text-xs text-slate-500">{[record.company.industry, record.company.city].filter(Boolean).join(" · ")}</p></div>
        <p className="text-sm font-semibold text-indigo-700">{record.payload.service}</p>
        <p className="text-sm">{formatCurrency(record.payload.quotedAmount)}{record.payload.acceptedQuoteRef ? ` · ${record.payload.acceptedQuoteRef}` : ""}</p>
        {record.payload.agreedScope && <p className="whitespace-pre-wrap text-xs text-slate-600">{record.payload.agreedScope}</p>}
        <p className="text-xs text-slate-500">{record.owner.name} · {formatDate(record.createdAt)}</p>
        {record.lead ? <Link className="text-sm font-semibold text-indigo-600" href="/leads">View Lead →</Link> : record.leadId ? <span className="text-xs text-slate-500">Moved to Leads</span> : user && hasPermission(user.role, "leads:write") && canEditWork(user, record.ownerId) && <button type="button" disabled={moving !== null} onClick={() => { void move(record.id); }} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">{moving === record.id ? "Moving…" : "Go to Lead →"}</button>}
      </article>)}</div>}
  </div>;
}
