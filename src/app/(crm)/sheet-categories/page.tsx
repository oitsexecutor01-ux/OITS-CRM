"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";
import { PageHelp } from "@/components/PageHelp";
import { BulkDataImportLink } from "@/components/BulkDataImportLink";

import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ExternalLink, FileSpreadsheet, Pencil, RefreshCw, Search, ShieldCheck, Trash2 } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { type SheetRecord } from "@/lib/google-sheets-data";

interface Category { id: string; sheetId: number; name: string; rowCount: number; removedCount: number; sourceRemoved: boolean }
interface Connection { id: string; spreadsheetId: string; title: string; enabled: boolean; isSyncing?: boolean; lastSyncedAt: string | null; lastError: string | null; ownerId: string | null; owner: { name: string } | null; canManage: boolean; categories: Category[] }
interface Status { config: { configured: boolean; email: string }; connections: Connection[]; assignees: { id: string; name: string }[] }
interface RecordsPage { columns: string[]; records: Array<SheetRecord & { crm?: { companyId: string | null; contactId: string | null; clientId: string | null } | null }>; total: number; pageSize: number; sourceRemoved: boolean }
const inputClass = "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const buttonClass = "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

async function readResponse(response: Response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Request failed. Please try again.");
  return data;
}

export default function SheetCategoriesPage() {
  const { user } = useAuth();
  const signedIn = !!user;
  const gm = user?.orgRole === "GENERAL_MANAGER";
  const [status, setStatus] = useState<Status | null>(null);
  const [spreadsheet, setSpreadsheet] = useState("");
  const [assignee, setAssignee] = useState("");
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const [selected, setSelected] = useState("");
  const [records, setRecords] = useState<RecordsPage | null>(null);
  const [directorySearch, setDirectorySearch] = useState("");
  const [search, setSearch] = useState("");
  const [removed, setRemoved] = useState(false);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [pendingSyncId, setPendingSyncId] = useState("");
  const pendingSyncRef = useRef("");
  const syncing = !!status?.connections.some(connection => connection.isSyncing);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [editing, setEditing] = useState<Connection | null>(null);
  const [deleting, setDeleting] = useState<Connection | null>(null);
  const [editLink, setEditLink] = useState("");
  const [dialogError, setDialogError] = useState("");
  const loadStatus = useCallback(async () => {
    const tracking = pendingSyncRef.current;
    const next: Status = await fetch("/api/sheets", { cache: "no-store" }).then(readResponse);
    setStatus(next);
    if (tracking && pendingSyncRef.current === tracking) {
      const connection = next.connections.find(item => item.id === tracking);
      if (connection && !connection.isSyncing) {
        pendingSyncRef.current = ""; setPendingSyncId("");
        if (connection.lastError) { setError(connection.lastError); setNotice(""); }
        else if (connection.lastSyncedAt) setNotice("Spreadsheet sync completed. Your data is up to date.");
        else setNotice("The previous sync stopped. Click Sync now to retry.");
      }
    }

  }, []);
  useLiveRefresh(["sheets", "team"], () => loadStatus());

  const connections = status?.connections.filter(connection => scope === "mine" ? connection.ownerId === user?.id || (connection.ownerId === null && user?.role === "FOUNDER_ADMIN") : !!connection.ownerId && connection.ownerId !== user?.id) || [];
  const visibleConnections = connections.filter(connection => matchesSearch(directorySearch, connection.title, connection.owner?.name, connection.categories.map(category => category.name)));
  const availableCategories = connections.flatMap(connection => connection.categories);
  const selectedCategory = availableCategories.find(category => category.id === selected) || availableCategories.find(category => !category.sourceRemoved);
  const categoryId = selectedCategory?.id || "";
  const canConnect = gm || user?.role === "FOUNDER_ADMIN" || status?.connections.some(connection => connection.ownerId === user?.id);
  useEffect(() => {
    if (!signedIn) return;
    void Promise.resolve().then(loadStatus).catch(error => setError(error.message));
    const timer = setInterval(() => { void loadStatus().then(() => setRevision(value => value + 1)).catch(error => setError(error.message)); }, syncing || pendingSyncId ? 5000 : 30000);
    return () => clearInterval(timer);
  }, [signedIn, loadStatus, syncing, pendingSyncId]);
  useEffect(() => {
    if (!signedIn || !categoryId) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setRecordsLoading(true);
      const params = new URLSearchParams({ categoryId, search, removed: String(removed), page: String(page) });
      void fetch(`/api/sheets/records?${params}`, { cache: "no-store", signal: controller.signal }).then(readResponse)
        .then(data => { setRecords(data); })
        .catch(error => { if (error.name !== "AbortError") setError(error.message); })
        .finally(() => { if (!controller.signal.aborted) setRecordsLoading(false); });
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [signedIn, categoryId, search, removed, page, revision]);

  async function action(fn: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError(""); setNotice("");
    try { await fn(); await loadStatus(); setRevision(value => value + 1); }
    catch (error) { setError(error instanceof Error ? error.message : "Request failed."); }
    finally { busyRef.current = false; setBusy(false); }
  }

  async function saveSheet(remove: boolean) {
    const connection = remove ? deleting : editing;
    if (!connection || busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setDialogError(""); setError(""); setNotice("");
    try {
      await fetch(`/api/sheets/${connection.id}`, {
        method: remove ? "DELETE" : "PATCH",
        ...(remove ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spreadsheet: editLink }) }),
      }).then(readResponse);
      setEditing(null); setDeleting(null);
      setSelected(""); setRecords(null); setPage(1);
      setNotice(remove ? "Sheet connection deleted. Synced CRM records were kept." : "Sheet link saved. Use Connect and Sync now to load a changed spreadsheet.");
      await loadStatus().catch(error => setError(error instanceof Error ? error.message : "Unable to refresh sheet status."));
      setRevision(value => value + 1);
    } catch (error) { setDialogError(error instanceof Error ? error.message : "Unable to update this sheet."); }
    finally { busyRef.current = false; setBusy(false); }
  }
  return <div className="space-y-6">
    <div className="flex items-start gap-3"><FileSpreadsheet className="mt-1 h-7 w-7 text-emerald-600" /><div>
      <h1 className="text-2xl font-bold text-slate-900">Sheet Categories<PageHelp page="sheet-categories" /></h1>
      <p className="text-sm text-slate-500">Each Google Sheets tab becomes a category. New rows and edits sync every 5 minutes while the CRM server or sync worker is running.</p>
    </div></div>
    <BulkDataImportLink />
    {error && <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{error}</div>}
    {notice && <div role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</div>}
    <div className="flex gap-2" aria-label="Sheet access">{(["mine", "team"] as const).map(value => <button key={value} className={scope === value ? buttonClass : inputClass} aria-pressed={scope === value} onClick={() => { setScope(value); setSelected(""); setRecords(null); setPage(1); setSearch(""); }}>{value === "mine" ? "My Sheets" : "Team Sheets"}</button>)}</div>
    {canConnect && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold text-slate-900">Connect a spreadsheet</h2>
      <form className="flex flex-wrap gap-3" onSubmit={event => { event.preventDefault(); void action(async () => {
        await fetch("/api/sheets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spreadsheet, enabled: true, ownerId: gm && assignee ? assignee : undefined }) }).then(readResponse);
        setNotice(gm && assignee ? "Sheet assigned. The employee can connect it from My Sheets." : "Connection saved. Use Sync now after sharing the sheet with the CRM.");
        setSpreadsheet(""); setAssignee("");
      }); }}>
        {gm && <select aria-label="Assign spreadsheet to" className={inputClass} value={assignee} onChange={event => setAssignee(event.target.value)}><option value="">Connect my assigned sheet</option>{status?.assignees.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select>}
        <input placeholder="Paste the Google Sheets link" aria-label="Google Sheets URL" required value={spreadsheet} onChange={event => setSpreadsheet(event.target.value)} className={`${inputClass} min-w-0 flex-1 basis-80`} />
        <button className={buttonClass} disabled={busy}> {gm && assignee ? "Assign sheet" : "Save connection"}</button>
      </form>
      <div className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">
        <p className="flex items-center gap-2 font-semibold text-slate-800"><ShieldCheck className="h-4 w-4" />Keep General access Restricted</p>
        {status?.config.email ? <p className="mt-2 break-all">Share this spreadsheet with <strong>{status.config.email}</strong> as <strong>Editor</strong> to save call results back to the sheet (Viewer supports import only).</p> : <p className="mt-2">Google access is not configured yet. Set up a Google Cloud service account, enable Google Sheets API, and configure its email and private key on the CRM server. Its sharing email will appear here.</p>}
        {status?.config.email && !status.config.configured && <p className="mt-2 text-amber-800">The service account private key is still missing from the server configuration.</p>}
        <p className="mt-2">Name tabs Hospital, Schools, etc. Use row 1 for unique column headers and include <strong>Record ID</strong>. Give each data row a unique, permanent ID, such as H001 or S001. Other columns can vary between tabs.</p>
        <p className="mt-2">Each data row creates or links a Company, Contact and Client. Name, Phone, Email, City and Address fill the matching CRM fields. Tab names become industry/category tags. Optional Contact Person, Service and Notes columns fill those details.</p>
        <p className="mt-2">For multiple contacts, use: <strong>Record ID | Company ID | Name | Branch | Contact Name | Designation | Phone | Email | City | Address</strong>. Repeat the same Company ID for all contacts/branches of one company in your sheet connection. Give each contact row a different Record ID. Company ID is optional; blank IDs use name-based matching or retain the existing company link. Branch rows store City and Address on the branch; optional Branch City and Branch Address columns override them. Designation (or Role) is the client person’s job title, separate from CRM staff access.</p>
        <p className="mt-2">Keep Record ID unchanged. Changing Company ID relinks that row while preserving the previous CRM history. Sheet edits update the linked records; CRM fields stay as entered until that field changes in the Sheet. Removed rows are marked here and their CRM records are retained. Synced staff records follow your reporting permissions.</p>
      </div>
    </section>}
    <SearchBox value={directorySearch} onChange={setDirectorySearch} label="Search sheet connections" placeholder="Spreadsheet, category or owner…" />
    {!status ? <p className="text-sm text-slate-500">Loading connections…</p> : !visibleConnections.length ? <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-500">{directorySearch ? "No spreadsheets match your search." : "No spreadsheets in this view."}</div> : visibleConnections.map(connection => <section key={connection.id} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><div>
        <h2 className="font-semibold">{connection.title}{scope === "team" && connection.owner ? ` · ${connection.owner.name}` : ""}</h2>
        <p className="text-xs text-slate-500">{connection.enabled ? "Automatic sync enabled" : "Sync paused"} · Last synced: {connection.lastSyncedAt ? new Date(connection.lastSyncedAt).toLocaleString() : "Not synced yet"}</p>
      </div><div className="flex flex-wrap items-center gap-3">
        {gm && connection.canManage && <>
          <button className={inputClass + " inline-flex items-center gap-2"} disabled={busy} aria-label={`Edit sheet for ${connection.owner?.name || connection.title}`} onClick={() => {
            setEditing(connection); setEditLink(`https://docs.google.com/spreadsheets/d/${connection.spreadsheetId}/edit`); setDialogError("");
          }}><Pencil className="h-4 w-4" />Edit</button>
          <button className={inputClass + " inline-flex items-center gap-2 text-red-700"} disabled={busy} aria-label={`Delete sheet for ${connection.owner?.name || connection.title}`} onClick={() => { setDeleting(connection); setDialogError(""); }}><Trash2 className="h-4 w-4" />Delete</button>
        </>}
        <a href={`https://docs.google.com/spreadsheets/d/${connection.spreadsheetId}/edit`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-indigo-600">Open Sheet <ExternalLink className="h-4 w-4" /></a>
        {connection.canManage && <button className={inputClass} disabled={busy} onClick={() => void action(async () => {
          await fetch("/api/sheets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ spreadsheet: connection.spreadsheetId, enabled: !connection.enabled }) }).then(readResponse);
        })}>{connection.enabled ? "Pause" : "Connect"}</button>}
        {connection.canManage && <button className={`${buttonClass} inline-flex items-center gap-2`} disabled={busy || connection.isSyncing || pendingSyncId === connection.id || !connection.enabled || !status.config.configured} onClick={() => void action(async () => {
          const result = await fetch("/api/sheets/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ connectionId: connection.id }) }).then(readResponse);
          if (result.status === "RUNNING") { pendingSyncRef.current = connection.id; setPendingSyncId(connection.id); setNotice(result.message); }
          else { pendingSyncRef.current = ""; setPendingSyncId(""); setNotice(`Synced ${result.categories} categories and ${result.rows} rows.`); }
        })}><RefreshCw className={`h-4 w-4 ${busy || connection.isSyncing || pendingSyncId === connection.id ? "animate-spin" : ""}`} />{connection.isSyncing || pendingSyncId === connection.id ? "Syncing…" : busy ? "Working…" : "Sync now"}</button>}
      </div></div>
      {connection.lastError && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{connection.lastError}</p>}
      {!connection.categories.length && <p className="text-sm text-slate-500">Categories will appear after the first successful sync, including empty tabs.</p>}
      <div className="flex flex-wrap gap-2">{connection.categories.map(category => <button key={category.id} onClick={() => { setSelected(category.id); setRecords(null); setPage(1); setSearch(""); }} className={`rounded-xl border px-4 py-3 text-left ${categoryId === category.id ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-200 text-slate-700"}`}>
        <span className="block text-sm font-semibold">{category.name}</span><span className="text-xs">{category.rowCount} rows{category.removedCount ? ` · ${category.removedCount} removed` : ""}{category.sourceRemoved ? " · Source removed" : ""}</span>
      </button>)}</div>
    </section>)}
    <Modal open={!!editing} onClose={() => { if (!busy) setEditing(null); }} title="Edit assigned sheet">
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void saveSheet(false); }}>
        <p className="text-sm text-slate-600">Assigned to {editing?.owner?.name}. Changing the link resets the category view and pauses sync. Synced CRM records are kept.</p>
        <label className="grid gap-2 text-sm">Google Sheets link<input required className={inputClass} value={editLink} disabled={busy} onChange={event => setEditLink(event.target.value)} /></label>
        {dialogError && <p role="alert" className="text-sm text-red-700">{dialogError}</p>}
        <div className="flex justify-end gap-3"><button type="button" className={inputClass} disabled={busy} onClick={() => setEditing(null)}>Cancel</button><button className={buttonClass} disabled={busy}>{busy ? "Saving…" : "Save changes"}</button></div>
      </form>
    </Modal>
    <Modal open={!!deleting} onClose={() => { if (!busy) setDeleting(null); }} title="Delete sheet connection">
      <p className="text-sm text-slate-600">Remove the sheet connection assigned to {deleting?.owner?.name}? This removes its synced category view and frees the employee for a new sheet assignment. The Google spreadsheet and synced CRM records are kept.</p>
      {dialogError && <p role="alert" className="mt-3 text-sm text-red-700">{dialogError}</p>}
      <div className="mt-4 flex justify-end gap-3"><button className={inputClass} disabled={busy} onClick={() => setDeleting(null)}>Cancel</button><button className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={() => void saveSheet(true)}>{busy ? "Deleting…" : "Delete connection"}</button></div>
    </Modal>
    {selectedCategory && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4"><h2 className="font-semibold">{selectedCategory?.name || "Category"}</h2><div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={removed} onChange={event => { setRemoved(event.target.checked); setPage(1); }} />Include removed rows</label>
        <label className="flex items-center gap-2"><Search className="h-4 w-4 text-slate-400" /><input type="search" aria-label="Search category" placeholder="Search category…" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} className={inputClass} /></label>
      </div></div>
      {records?.sourceRemoved && <p className="bg-amber-50 p-3 text-sm text-amber-800">This tab was removed from Google Sheets. Its last synced data is retained below.</p>}
      {!records || recordsLoading ? <p className="p-6 text-sm text-slate-500">Loading data…</p> : !records.records.length ? <p className="p-6 text-sm text-slate-500">{search ? "No matching rows." : "No rows to display. Add data in Google Sheets, then sync."}</p> : <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-slate-500"><tr>{records.columns.map(column => <th key={column} className="whitespace-nowrap px-4 py-3 font-medium">{column}</th>)}<th className="px-4 py-3">CRM records</th><th className="px-4 py-3">Status</th></tr></thead><tbody>{records.records.map(record => <tr key={record.recordId} className="border-t border-slate-100">{records.columns.map(column => <td key={column} className="max-w-sm whitespace-pre-wrap break-words px-4 py-3">{record.cells[column] || "—"}</td>)}<td className="whitespace-nowrap px-4 py-3 text-xs"><div className="flex gap-3 text-indigo-600">{record.crm?.companyId && <Link href={`/companies/${record.crm.companyId}`}>Company</Link>}{record.crm?.contactId && <Link href={record.crm.companyId ? `/companies/${record.crm.companyId}#contact-${record.crm.contactId}` : "/contacts"}>Contact</Link>}{record.crm?.clientId && <Link href={`/clients/${record.crm.clientId}`}>Client</Link>}{!record.crm && <span className="text-slate-500">Sync to link</span>}</div></td><td className="whitespace-nowrap px-4 py-3 text-xs">{record.sourceRemoved || records.sourceRemoved ? "Source removed" : "Synced"}</td></tr>)}</tbody></table></div>}
      {records && <div className="flex items-center justify-between border-t p-4 text-sm"><span>{records.total} rows · Page {page}</span><div className="flex gap-2"><button className={inputClass} disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button><button className={inputClass} disabled={page * records.pageSize >= records.total} onClick={() => setPage(value => value + 1)}>Next</button></div></div>}
    </section>}
  </div>;
}
