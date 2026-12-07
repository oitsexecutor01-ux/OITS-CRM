"use client";
import { PageHelp } from "@/components/PageHelp";
import { DataRecordCall, type DataLastCall } from "@/components/DataRecordCall";
import { DataRecordRemark } from "@/components/DataRecordRemark";
import { DataRecordActions } from "@/components/DataRecordActions";
import { DataRecordStatus, type DataStatus } from "@/components/DataRecordStatus";
import { CampaignForm } from "@/components/CampaignForm";
import { downloadDataRecords } from "@/lib/data-export";
import { DataFolders } from "@/components/DataFolders";
import { BulkDataImportLink } from "@/components/BulkDataImportLink";
import { DashboardCalendar } from "@/components/DashboardCalendar";
import { WorkflowActions } from "@/components/WorkflowActions";
import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRouter } from "next/navigation";
import { MessageSquare, Mail, Trash2, Download, Megaphone, ChevronLeft, ChevronRight } from "lucide-react";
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
    status?: DataStatus;
    remark?: string;
    lastCall?: DataLastCall;
    service?: string; quotedAmount?: number | null; acceptedQuoteRef?: string | null; agreedScope?: string | null;
    contact?: ProfileContact | null;
    contacts?: ProfileContact[];
    primaryContactIndex?: number;
  };
}
export default function DataPage() {
  return <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}><DataPageContent /></Suspense>;
}

function DataPageContent() {
  const { user } = useAuth();
  const router = useRouter();
  const [records, setRecords] = useState<DataRow[]>([]);
  const params = useSearchParams();
  const [selectedFolder, setFolderId] = useState<string | null>(null);
  const folderId = selectedFolder ?? params.get("folderId") ?? "";
  const [campaignRecords, setCampaignRecords] = useState<string[] | null>(null);
  const [loadedFilter, setLoadedFilter] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState(false);
  const [folderRefresh, setFolderRefresh] = useState(0);
  const [notice, setNotice] = useState("");
  const [moving, setMoving] = useState<string | null>(null);
  const [pageInput, setPageInput] = useState("");
  const [rowsPerPage, setRowsPerPage] = useState(25);
  const [pagination, setPagination] = useState({ page: 1, filterKey: "" });
  const [contactChoices, setContactChoices] = useState<Record<string, number>>({});
  const load = useCallback(async (signal?: AbortSignal) => {
    if (signal?.aborted) return;
    setLoading(true); setRecords([]);
    try {
      const res = await fetch(`/api/data?${new URLSearchParams({ search, ...(folderId ? { folderId } : {}) })}`, { signal });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load data.");
      if (!signal?.aborted) { setRecords(json.records); setLoadedFilter(JSON.stringify([search, folderId])); setError(""); }
    } catch (error) {
      if (!signal?.aborted) setError(error instanceof Error ? error.message : "Unable to load data.");
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [search, folderId]);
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
  async function deleteAll() {
    if (deleting || !window.confirm("Delete ALL Data records available to your account, across every folder? Search and folder filters do not limit this action.\n\nFolders, existing companies, contacts and promoted leads will be kept. This cannot be undone.")) return;
    setDeleting(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/data", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to delete Data records.");
      setNotice(`${json.deletedRecords} Data records deleted.`); setFolderRefresh(current => current + 1);
      await load();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to delete Data records."); }
    finally { setDeleting(false); }
  }
  const filterKey = JSON.stringify([search, folderId]);
  const totalPages = Math.max(1, Math.ceil(records.length / rowsPerPage));
  const currentPage = pagination.filterKey === filterKey ? Math.min(pagination.page, totalPages) : 1;
  const pageNumbers = Array.from(new Set([1, totalPages, ...Array.from({ length: 5 }, (_, index) => currentPage - 2 + index)]))
    .filter(page => page >= 1 && page <= totalPages).sort((a, b) => a - b);
  const mobilePages = Array.from(new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]))
    .filter(page => page >= 1 && page <= totalPages).sort((a, b) => a - b);
  const pageStart = (currentPage - 1) * rowsPerPage;
  const visibleRecords = records.slice(pageStart, pageStart + rowsPerPage);
  const changePage = (page: number) => setPagination({ page: Math.max(1, Math.min(page, totalPages)), filterKey });
  const resultsReady = !loading && !deleting && !error && loadedFilter === JSON.stringify([search, folderId]) && records.length > 0;
  return <div className="min-w-0 space-y-4 sm:space-y-6">
    {campaignRecords && <CampaignForm recordIds={campaignRecords} onClose={() => setCampaignRecords(null)} />}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-slate-900">Data<PageHelp page="data" /></h1><p className="text-sm text-slate-500">Save company, service and location details, then send a record to Leads.</p></div>
      <div className="grid w-full grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center [&>a]:min-h-11 [&>a]:justify-center [&>button]:min-h-11 [&>button]:justify-center"><BulkDataImportLink folderId={folderId} />{user && hasPermission(user.role, "leads:write") && <div className="min-w-0 [&>button]:min-h-11 [&>button]:w-full [&>button]:justify-center"><ClientProfileForm destination="data" onSaved={() => { void load(); }} /></div>}</div>
    </div>
    <DataFolders value={folderId} onChange={setFolderId} disabled={deleting} refreshKey={folderRefresh} onDeleted={(ids, count) => {
      setNotice(`${ids.length} folder(s) and ${count} Data records deleted.`);
      if (ids.includes(folderId)) setFolderId(""); else void load();
    }} />
    <input aria-label="Search data" type="search" placeholder="Search company, contact, phone, email or service…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-slate-500">{loadedFilter !== JSON.stringify([search, folderId]) || loading ? "Loading results…" : `${records.length} matching Data records`}</p>
      <div className="grid w-full grid-cols-1 gap-2 min-[380px]:grid-cols-2 sm:flex sm:w-auto sm:flex-wrap [&>a]:min-h-11 [&>a]:text-center [&>button]:min-h-11 [&>button]:justify-center">
        <button type="button" disabled={!resultsReady} onClick={() => downloadDataRecords(records)} className="min-[380px]:col-span-2 inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 disabled:opacity-50 sm:px-4 sm:py-2 sm:text-sm"><Download className="h-4 w-4" />Download filtered data ({resultsReady ? records.length : 0})</button>
        {user && hasPermission(user.role, "leads:write") && <button type="button" disabled={!resultsReady} onClick={() => setCampaignRecords(records.map(record => record.id))} className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-indigo-600 px-2 py-2 text-xs font-semibold text-white disabled:opacity-50 sm:gap-2 sm:px-4 sm:text-sm"><Megaphone className="h-4 w-4" />Move to campaign</button>}
        <Link href="/campaigns" className="inline-flex items-center justify-center whitespace-nowrap rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs font-semibold text-slate-700 sm:px-4 sm:text-sm">View campaigns</Link>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-500 sm:border-0 sm:bg-transparent sm:p-0 sm:text-sm">
      <label className="flex items-center gap-2 whitespace-nowrap">Rows per page
        <select aria-label="Rows per page" value={rowsPerPage} onChange={event => { setRowsPerPage(Number(event.target.value)); changePage(1); }} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
          {[25, 50, 75, 100, 150].map(size => <option key={size} value={size}>{size}</option>)}
        </select>
      </label>
      <div className="flex items-center gap-3 sm:ml-auto">
        {user && hasPermission(user.role, "leads:write") && <button type="button" disabled={deleting || moving !== null} onClick={() => void deleteAll()} className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" />{deleting ? "Deleting…" : "Delete all"}</button>}
      </div>
      {resultsReady && <p className="w-full text-xs sm:order-last sm:w-auto" aria-live="polite">Showing {pageStart + 1}–{Math.min(pageStart + rowsPerPage, records.length)} of {records.length} records</p>}
    </div>
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
      <p>{error}</p>
      <button type="button" onClick={() => { void load(); }} className="mt-2 font-semibold underline">Retry</button>
    </div>}
    {loading ? <p className="text-sm text-slate-500">Loading data…</p> : error && records.length === 0 ? null : records.length === 0 ? <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-slate-500">{folderId ? "This folder has no matching data. Use Bulk Data Import to upload records." : "No data found. Add a data profile to get started."}</p> :
      <div className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <p className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500 sm:hidden">Swipe left or right to view contact details and actions ↔</p>
        <div role="region" aria-label="Scrollable Data table" tabIndex={0} className="overflow-x-auto overscroll-x-contain focus-visible:outline-2 focus-visible:outline-indigo-500">
        <table className="w-full min-w-[1150px] text-left text-sm">
          <caption className="sr-only">Data records matching the current search and folder filters</caption>
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
            <tr>{["#", "Company / Industry", "Contact person", "Phone / Email", "Service / Quote", "Status", "Remark", "Owner / Date", "Actions"].map(label => <th key={label} scope="col" className="px-4 py-3">{label}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-200">{visibleRecords.map((record, rowIndex) => {
        const people = profileContacts(record.payload);
        const contactIndex = contactChoices[record.id] ?? record.payload.primaryContactIndex ?? 0;
        const contact = people[contactIndex] || primaryProfileContact(record.payload);
        const phone = normalizePhone(contact?.phone || contact?.whatsappNumber);
        const whatsapp = normalizePhone(contact?.whatsappNumber || contact?.phone);
        const canCall = /^[1-9]\d{6,14}$/.test(phone);
        const canWhatsApp = /^[1-9]\d{6,14}$/.test(whatsapp);
        const email = contact?.email?.trim() || "";
        const canEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
        return <tr key={record.id} className="align-top hover:bg-slate-50">
        <td className="px-4 py-4 text-xs tabular-nums text-slate-500">{pageStart + rowIndex + 1}</td>
        <th scope="row" className="min-w-52 max-w-72 px-4 py-4 font-normal">
          <p className="break-words font-semibold text-slate-900">{record.company.name}</p>
          <p className="mt-1 text-xs text-slate-500">{[record.company.industry, record.company.city].filter(Boolean).join(" · ") || "—"}</p>
        </th>
        <td className="min-w-44 max-w-60 px-4 py-4">
        {people.length > 1 ? <label className="block text-xs font-semibold text-slate-600">Contact actions · {people.length} people
          <select aria-label={`Contact actions for ${record.company.name}`} value={contactIndex} onChange={e => setContactChoices(current => ({ ...current, [record.id]: Number(e.target.value) }))} className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-xs font-normal">{people.map((person, index) => <option key={index} value={index}>{person.name}{person.jobTitle ? ` · ${person.jobTitle}` : ""}{index === (record.payload.primaryContactIndex ?? 0) ? " · Primary" : ""}</option>)}</select>
        </label> : <p className="text-xs text-slate-600">{contact?.name || "—"}{contact?.jobTitle ? ` · ${contact.jobTitle}` : ""}</p>}
        </td>
        <td className="min-w-40 max-w-56 space-y-1 px-4 py-4 text-xs text-slate-600">
          <p className="break-all">{contact?.phone || contact?.whatsappNumber || "—"}</p>
          {contact?.whatsappNumber && contact.whatsappNumber !== contact.phone && <p className="break-all text-slate-500">WA: {contact.whatsappNumber}</p>}
          <p className="break-all">{email || "—"}</p>
        </td>
        <td className="min-w-40 max-w-60 space-y-1 px-4 py-4">
          <p className="text-xs font-semibold text-indigo-700">{record.payload.service || "—"}</p>
          <p className="text-xs text-slate-600">{formatCurrency(record.payload.quotedAmount)}{record.payload.acceptedQuoteRef ? ` · ${record.payload.acceptedQuoteRef}` : ""}</p>
          {record.payload.agreedScope && <p className="whitespace-pre-wrap break-words text-xs text-slate-500">{record.payload.agreedScope}</p>}
        </td>
        <td className="px-4 py-4"><DataRecordStatus id={record.id} companyName={record.company.name} value={record.payload.status ?? null} canManage={record.canManage} onSaved={status => setRecords(current => current.map(row => row.id === record.id ? { ...row, payload: { ...row.payload, status } } : row))} /></td>
        <td className="px-4 py-4"><DataRecordRemark id={record.id} companyName={record.company.name} value={record.payload.remark ?? ""} canManage={record.canManage} onSaved={remark => setRecords(current => current.map(row => row.id === record.id ? { ...row, payload: { ...row.payload, remark } } : row))} /></td>
        <td className="min-w-32 space-y-1 px-4 py-4 text-xs text-slate-500"><p>{record.owner.name}</p><p className="whitespace-nowrap">{formatDate(record.createdAt)}</p></td>
        <td className="w-80 min-w-80 px-4 py-4">
        <div className="space-y-2">
        <div className="grid grid-cols-3 gap-1.5 whitespace-nowrap [&>a]:justify-center">
          <DataRecordCall id={record.id} phone={phone} name={contact?.name || record.company.name} disabled={!canCall || !record.canManage}
            onSaved={lastCall => setRecords(current => current.map(row => row.id === record.id ? { ...row, payload: { ...row.payload, lastCall } } : row))} />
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
        </div>
        {record.payload.lastCall && <p className="whitespace-normal text-[11px] text-slate-600">
          <span className="font-semibold text-sky-700">Last called: </span>
          {new Date(record.payload.lastCall.occurredAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST
          <span className="block">{record.payload.lastCall.contactName} · +{record.payload.lastCall.phone} · {record.payload.lastCall.staffName}</span>
          <span className="block text-slate-400">Dialer requested · Call result pending</span>
        </p>}
        <div className={`grid items-center gap-1.5 whitespace-nowrap [&>a]:justify-center [&>button]:justify-center [&>button]:min-h-8 ${record.leadId ? "grid-cols-1" : "grid-cols-2"}`}>
        {record.lead ? <Link className="inline-flex h-8 items-center rounded-lg border border-indigo-200 bg-indigo-50 px-1.5 font-semibold text-indigo-600" href="/leads">View Lead →</Link> : record.leadId ? <span className="text-center text-xs text-slate-500">Moved to Leads</span> : record.canManage && <button type="button" disabled={moving !== null} onClick={() => { void move(record.id); }} className="inline-flex h-8 items-center rounded-lg bg-indigo-600 px-1.5 text-xs font-semibold text-white disabled:opacity-50">{moving === record.id ? "Moving…" : "Go to Lead →"}</button>}
          {!record.leadId && <WorkflowActions step="DATA" recordId={record.id} />}
        </div>
        {record.canManage && <div className="grid grid-cols-2 gap-1.5 [&>button]:justify-center [&>p]:col-span-2"><DataRecordActions record={record} onChanged={() => { setFolderRefresh(value => value + 1); void load(); }} /></div>}
        </div>
        {!canCall && !canWhatsApp && <p className="mt-2 text-xs text-slate-400">No contact number saved.</p>}
        </td>
      </tr>;
      })}</tbody></table></div></div>}
    {resultsReady && <nav aria-label="Data table pagination" className="flex flex-col items-center justify-center gap-3">
      <div className="flex w-full items-center justify-between gap-2 sm:justify-center">
        <button type="button" disabled={currentPage === 1} onClick={() => changePage(currentPage - 1)} className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:opacity-40 sm:hidden"><ChevronLeft className="h-4 w-4" />Previous</button>
        <p className="whitespace-nowrap text-xs text-slate-500 sm:text-sm" aria-live="polite">Page {currentPage} of {totalPages}</p>
        <button type="button" disabled={currentPage === totalPages} onClick={() => changePage(currentPage + 1)} className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 disabled:opacity-40 sm:hidden">Next<ChevronRight className="h-4 w-4" /></button>
      </div>
      <div className="flex items-center justify-center gap-1 sm:hidden">
        {mobilePages.map((page, index) => <span key={page} className="inline-flex items-center gap-1">
          {index > 0 && page - mobilePages[index - 1] > 1 && <span aria-hidden="true" className="px-0.5 text-xs text-slate-500">…</span>}
          <button type="button" aria-label={`Go to page ${page}`} aria-current={currentPage === page ? "page" : undefined} onClick={() => changePage(page)} className={`flex h-10 min-w-9 items-center justify-center rounded-xl border px-2 text-xs font-semibold ${currentPage === page ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 bg-white text-slate-700"}`}>{page}</button>
        </span>)}
      </div>
      <div className="hidden flex-wrap items-center justify-center gap-2 sm:flex">
        <button type="button" disabled={currentPage === 1} onClick={() => changePage(1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 disabled:opacity-40">First</button>
        <button type="button" disabled={currentPage === 1} onClick={() => changePage(currentPage - 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 disabled:opacity-40">Previous</button>
        {pageNumbers.map((page, index) => <span key={page} className="inline-flex items-center gap-2">
          {index > 0 && page - pageNumbers[index - 1] > 1 && <span aria-hidden="true" className="px-1 text-slate-500">…</span>}
          <button type="button" aria-label={`Go to page ${page}`} aria-current={currentPage === page ? "page" : undefined} onClick={() => changePage(page)} className={`min-w-10 rounded-lg border px-3 py-2 text-sm font-semibold ${currentPage === page ? "border-indigo-600 bg-indigo-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"}`}>{page}</button>
        </span>)}
        <button type="button" disabled={currentPage === totalPages} onClick={() => changePage(currentPage + 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 disabled:opacity-40">Next</button>
        <button type="button" disabled={currentPage === totalPages} onClick={() => changePage(totalPages)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 disabled:opacity-40">Last</button>
      </div>
      <form className="flex w-full max-w-xs items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white p-2 text-xs sm:w-auto sm:max-w-none sm:border-0 sm:bg-transparent sm:p-0 sm:text-sm" onSubmit={event => {
        event.preventDefault();
        const targetPage = Number(pageInput);
        if (Number.isInteger(targetPage) && targetPage >= 1 && targetPage <= totalPages) { changePage(targetPage); setPageInput(""); }
      }}>
        <label htmlFor="data-page-jump" className="text-slate-500">Go to page</label>
        <input id="data-page-jump" type="number" inputMode="numeric" required min={1} max={totalPages} step={1} value={pageInput} onChange={event => setPageInput(event.target.value)} placeholder={String(currentPage)} className="min-w-0 w-20 rounded-lg border border-slate-200 bg-white px-3 py-2 text-center text-slate-700" />
        <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-700">OK</button>
      </form>
    </nav>}
    <DashboardCalendar step="DATA" />
  </div>;
}
