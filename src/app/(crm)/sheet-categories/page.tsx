"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, FileSpreadsheet, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { useAuth } from "@/components/AppShell";
import { DEFAULT_SPREADSHEET_ID, type SheetRecord } from "@/lib/google-sheets-data";

interface Category { id: string; sheetId: number; name: string; rowCount: number; removedCount: number; sourceRemoved: boolean }
interface Connection { id: string; spreadsheetId: string; title: string; enabled: boolean; lastSyncedAt: string | null; lastError: string | null; categories: Category[] }
interface Status { config: { configured: boolean; email: string }; connections: Connection[] }
interface RecordsPage { columns: string[]; records: Array<SheetRecord & { crm?: { companyId: string | null; contactId: string | null; clientId: string | null } | null }>; total: number; pageSize: number; sourceRemoved: boolean }
const inputClass = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const buttonClass = "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

async function readResponse(response: Response) {
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed. Please try again.");
  return data;
}

export default function SheetCategoriesPage() {
  const { user } = useAuth();
  const admin = user?.role === "FOUNDER_ADMIN";
  const [status, setStatus] = useState<Status | null>(null);
  const [spreadsheet, setSpreadsheet] = useState(`https://docs.google.com/spreadsheets/d/${DEFAULT_SPREADSHEET_ID}/edit`);
  const [selected, setSelected] = useState("");
  const [records, setRecords] = useState<RecordsPage | null>(null);
  const [search, setSearch] = useState("");
  const [removed, setRemoved] = useState(false);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const loadStatus = useCallback(async () => {
    const next: Status = await fetch("/api/sheets", { cache: "no-store" }).then(readResponse);
    setStatus(next);
    setSelected(current => current || next.connections.flatMap(connection => connection.categories).find(category => !category.sourceRemoved)?.id || "");
  }, []);
  useEffect(() => {
    if (!admin) return;
    void Promise.resolve().then(loadStatus).catch(error => setError(error.message));
    const timer = setInterval(() => { void loadStatus().then(() => setRevision(value => value + 1)).catch(error => setError(error.message)); }, 30000);
    return () => clearInterval(timer);
  }, [admin, loadStatus]);
  useEffect(() => {
    if (!admin || !selected) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setRecordsLoading(true);
      const params = new URLSearchParams({ categoryId: selected, search, removed: String(removed), page: String(page) });
      void fetch(`/api/sheets/records?${params}`, { cache: "no-store", signal: controller.signal }).then(readResponse)
        .then(data => { setRecords(data); })
        .catch(error => { if (error.name !== "AbortError") setError(error.message); })
        .finally(() => { if (!controller.signal.aborted) setRecordsLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [admin, selected, search, removed, page, revision]);

  async function action(fn: () => Promise<void>) {
    setBusy(true); setError(""); setNotice("");
    try { await fn(); await loadStatus(); setRevision(value => value + 1); }
    catch (error) { setError(error instanceof Error ? error.message : "Request failed."); }
    finally { setBusy(false); }
  }
  if (user && !admin) return <div className="rounded-xl border bg-white p-6">Sheet categories are currently available to admins only.</div>;
  const selectedCategory = status?.connections.flatMap(connection => connection.categories).find(category => category.id === selected);
  return <div className="space-y-6">
    <div className="flex items-start gap-3"><FileSpreadsheet className="mt-1 h-7 w-7 text-emerald-600" /><div>
      <h1 className="text-2xl font-bold text-slate-900">Sheet Categories</h1>
      <p className="text-sm text-slate-500">Each Google Sheets tab becomes a category. New rows and edits sync every 5 minutes while the CRM server or sync worker is running.</p>
    </div></div>
    {error && <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</div>}
    {notice && <div role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div>}
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold text-slate-900">Connect a spreadsheet</h2>
      <form className="flex flex-wrap gap-3" onSubmit={event => { event.preventDefault(); void action(async () => {
        await fetch("/api/sheets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spreadsheet, enabled: true }) }).then(readResponse);
        setNotice("Spreadsheet saved. Complete Google access setup, then click Sync now.");
      }); }}>
        <input aria-label="Google Sheets URL" required value={spreadsheet} onChange={event => setSpreadsheet(event.target.value)} className={`${inputClass} min-w-0 flex-1 basis-80`} />
        <button className={buttonClass} disabled={busy || !admin}>Save connection</button>
      </form>
      <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
        <p className="flex items-center gap-2 font-semibold text-slate-800"><ShieldCheck className="h-4 w-4" />Keep General access Restricted</p>
        {status?.config.email ? <p className="mt-2 break-all">Share this spreadsheet with <strong>{status.config.email}</strong> as <strong>Viewer</strong>.</p> : <p className="mt-2">Google access is not configured yet. Set up a Google Cloud service account, enable Google Sheets API, and configure its email and private key on the CRM server. Its sharing email will appear here.</p>}
        {status?.config.email && !status.config.configured && <p className="mt-2 text-amber-800">The service account private key is still missing from the server configuration.</p>}
        <p className="mt-2">Name tabs Hospital, Schools, etc. Use row 1 for unique column headers and include <strong>Record ID</strong>. Give each data row a unique, permanent ID, such as H001 or S001. Other columns can vary between tabs.</p>
        <p className="mt-2">Each data row creates or links a Company, Contact and Client. Name, Phone, Email, City and Address fill the matching CRM fields. Tab names become industry/category tags. Optional Contact Person, Service and Notes columns fill those details.</p>
        <p className="mt-2">Keep Record ID unchanged. Sheet edits update the linked records; CRM fields stay as entered until that field changes in the Sheet. Removed rows are marked here and their CRM records are retained. Other team members can view the synced records in Companies, Contacts and Clients.</p>
      </div>
    </section>
    {!status ? <p className="text-sm text-slate-500">Loading connections…</p> : !status.connections.length ? <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-500">Save your spreadsheet above to get started.</div> : status.connections.map(connection => <section key={connection.id} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div>
        <h2 className="font-semibold">{connection.title}</h2>
        <p className="text-xs text-slate-500">{connection.enabled ? "Automatic sync enabled" : "Sync paused"} · Last synced: {connection.lastSyncedAt ? new Date(connection.lastSyncedAt).toLocaleString() : "Not synced yet"}</p>
      </div><div className="flex flex-wrap items-center gap-3">
        <a href={`https://docs.google.com/spreadsheets/d/${connection.spreadsheetId}/edit`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-indigo-600">Open Sheet <ExternalLink className="h-4 w-4" /></a>
        <button className={inputClass} disabled={busy} onClick={() => void action(async () => {
          await fetch("/api/sheets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spreadsheet: connection.spreadsheetId, enabled: !connection.enabled }) }).then(readResponse);
        })}>{connection.enabled ? "Pause" : "Resume"}</button>
        <button className={`${buttonClass} inline-flex items-center gap-2`} disabled={busy || !connection.enabled || !status.config.configured} onClick={() => void action(async () => {
          const result = await fetch("/api/sheets/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ connectionId: connection.id }) }).then(readResponse);
          setNotice(`Synced ${result.categories} categories and ${result.rows} rows.`);
        })}><RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} />{busy ? "Working…" : "Sync now"}</button>
      </div></div>
      {connection.lastError && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{connection.lastError}</p>}
      {!connection.categories.length && <p className="text-sm text-slate-500">Categories will appear after the first successful sync, including empty tabs.</p>}
      <div className="flex flex-wrap gap-2">{connection.categories.map(category => <button key={category.id} onClick={() => { setSelected(category.id); setRecords(null); setPage(1); setSearch(""); }} className={`rounded-xl border px-4 py-3 text-left ${selected === category.id ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-200 text-slate-700"}`}>
        <span className="block text-sm font-semibold">{category.name}</span><span className="text-xs">{category.rowCount} rows{category.removedCount ? ` · ${category.removedCount} removed` : ""}{category.sourceRemoved ? " · Source removed" : ""}</span>
      </button>)}</div>
    </section>)}
    {selected && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><h2 className="font-semibold">{selectedCategory?.name || "Category"}</h2><div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={removed} onChange={event => { setRemoved(event.target.checked); setPage(1); }} />Include removed rows</label>
        <label className="flex items-center gap-2"><Search className="h-4 w-4 text-slate-400" /><input aria-label="Search category" placeholder="Search category…" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} className={inputClass} /></label>
      </div></div>
      {records?.sourceRemoved && <p className="bg-amber-50 p-3 text-sm text-amber-800">This tab was removed from Google Sheets. Its last synced data is retained below.</p>}
      {!records || recordsLoading ? <p className="p-6 text-sm text-slate-500">Loading data…</p> : !records.records.length ? <p className="p-6 text-sm text-slate-500">{search ? "No matching rows." : "No rows to display. Add data in Google Sheets, then sync."}</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-500"><tr>{records.columns.map(column => <th key={column} className="whitespace-nowrap px-4 py-3 font-medium">{column}</th>)}<th className="px-4 py-3">CRM records</th><th className="px-4 py-3">Status</th></tr></thead><tbody>{records.records.map(record => <tr key={record.recordId} className="border-t border-slate-100">{records.columns.map(column => <td key={column} className="max-w-sm whitespace-pre-wrap break-words px-4 py-3">{record.cells[column] || "—"}</td>)}<td className="whitespace-nowrap px-4 py-3 text-xs"><div className="flex gap-3 text-indigo-600">{record.crm?.companyId && <Link href={`/companies/${record.crm.companyId}`}>Company</Link>}{record.crm?.contactId && <Link href="/contacts">Contact</Link>}{record.crm?.clientId && <Link href={`/clients/${record.crm.clientId}`}>Client</Link>}{!record.crm && <span className="text-slate-500">Sync to link</span>}</div></td><td className="whitespace-nowrap px-4 py-3 text-xs">{record.sourceRemoved || records.sourceRemoved ? "Source removed" : "Synced"}</td></tr>)}</tbody></table></div>}
      {records && <div className="flex items-center justify-between border-t p-4 text-sm"><span>{records.total} rows · Page {page}</span><div className="flex gap-2"><button className={inputClass} disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button><button className={inputClass} disabled={page * records.pageSize >= records.total} onClick={() => setPage(value => value + 1)}>Next</button></div></div>}
    </section>}
  </div>;
}
