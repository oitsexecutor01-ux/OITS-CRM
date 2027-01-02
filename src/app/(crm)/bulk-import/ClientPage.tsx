"use client";

import { PageHelp } from "@/components/PageHelp";
import { requestBulkImport } from "@/lib/bulk-import-request";
import { DataFolders } from "@/components/DataFolders";
import { Fragment, Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download, FileSpreadsheet, Plus, Trash2, Upload } from "lucide-react";
import { useAuth } from "@/components/AppShell";
import { hasUserPermission } from "@/lib/rbac";
import { MAX_EXTRA_PHONES } from "@/lib/profile-contact";
import {
  BULK_BATCH_SIZE, BULK_FIELDS, BULK_MAX_BYTES, BULK_MAX_ROWS, BULK_FILE_ACCEPT, MAX_EXTRA_CONTACTS, bulkPhoneColumns, bulkResultsCsv, validateBulkFile,
  type BulkExtraContact, type BulkField, type BulkPreviewRow, type BulkResult, type BulkRow,
} from "@/lib/bulk-data-import";

type ParsedFile = {
  fileName: string; sheetName: string; sheetNames: string[]; headers: string[];
  headerRow: number; warnings: string[];
  suggestedMapping: Partial<Record<BulkField, string>>;
  rows: { rowNumber: number; cells: Record<string, string> }[];
};
const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";
const addClass = "absolute right-0 top-0 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline disabled:opacity-50";
const removeClass = "absolute right-0 top-0 inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline disabled:opacity-50";
const buttonClass = "rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";
const secondaryClass = "rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";

export default function BulkDataImportPage() {
  return <Suspense fallback={<p className="text-sm text-slate-500">Loading…</p>}><BulkDataImportPageContent /></Suspense>;
}

function BulkDataImportPageContent() {
  const { user, loading: authLoading } = useAuth();
  const params = useSearchParams();
  const campaignId = params.get("campaignId") || "";
  const [targetCampaign, setTargetCampaign] = useState<{ id: string; name: string } | null>(null);
  const [campaignErrorState, setCampaignErrorState] = useState<{ id: string; message: string } | null>(null);
  const campaignError = campaignId && campaignErrorState?.id === campaignId ? campaignErrorState.message : "";
  const campaignReady = !campaignId || targetCampaign?.id === campaignId;
  useEffect(() => {
    if (!campaignId) return;
    const controller = new AbortController();
    fetch(`/api/campaigns/${encodeURIComponent(campaignId)}?summary=1`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load campaign.");
        if (!controller.signal.aborted) { setTargetCampaign(data.campaign); setCampaignErrorState(null); }
      }).catch(error => { if (!controller.signal.aborted) setCampaignErrorState({ id: campaignId, message: error.message }); });
    return () => controller.abort();
  }, [campaignId]);
  const [selectedFolder, setFolderId] = useState<string | null>(null);
  const folderId = selectedFolder ?? params.get("folderId") ?? "";
  const [step, setStep] = useState(1);
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [mapping, setMapping] = useState<Partial<Record<BulkField, string>>>({});
  // Spreadsheet columns for numbers beyond Mobile Number; "" is a field not mapped yet.
  const [extraPhoneColumns, setExtraPhoneColumns] = useState<string[]>([]);
  const [extraContactColumns, setExtraContactColumns] = useState<BulkExtraContact[]>([]);
  const [extraWhatsappColumns, setExtraWhatsappColumns] = useState<string[]>([]);
  const [extraEmailColumns, setExtraEmailColumns] = useState<string[]>([]);
  // WhatsApp may reuse a column already mapped to a mobile number, so it is checked separately.
  const whatsappColumns = [mapping.whatsappNumber || "", ...extraWhatsappColumns].filter(Boolean);
  const fieldColumns = [...Object.entries(mapping).filter(([key]) => key !== "whatsappNumber").map(([, column]) => column), ...extraPhoneColumns, ...extraEmailColumns, ...extraContactColumns.flatMap(person => [person.name, person.phone, person.email || ""])].filter(Boolean);
  const phoneColumns = useMemo(() => parsed ? bulkPhoneColumns(parsed.headers, parsed.rows) : [], [parsed]);
  const [defaultService, setDefaultService] = useState("General enquiry");
  const [reuseExisting, setReuseExisting] = useState(false);
  const [preview, setPreview] = useState<BulkPreviewRow[]>([]);
  const [results, setResults] = useState<BulkResult[]>([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(1);
  const canImport = !!user && hasUserPermission(user, "imports:write") && hasUserPermission(user, "leads:write");

  useEffect(() => {
    if (!importing) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [importing]);

  async function parseFile(selected: File, sheetName?: string, headerRow?: number) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      if (!campaignReady) throw new Error("Wait for the campaign to load before importing.");
      if (!folderId && !campaignId) throw new Error("Choose a folder before uploading a file.");
      validateBulkFile(selected);
      const { parseBulkFileBytes } = await import("@/lib/bulk-file-parser");
      const data: ParsedFile = parseBulkFileBytes(await selected.arrayBuffer(), selected.name, sheetName, headerRow);
      setReuseExisting(false); setFile(selected); setParsed(data); setMapping(data.suggestedMapping); setExtraPhoneColumns([]); setExtraWhatsappColumns([]); setExtraEmailColumns([]); setExtraContactColumns([]); setPreview([]); setResults([]);
      setSearch(""); setFilter("all"); setPage(1); setProgress(0); setStep(2);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to read this file."); }
    finally { busyRef.current = false; setBusy(false); }
  }

  async function makePreview(reuse = reuseExisting) {
    if (!parsed || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      if (new Set(whatsappColumns).size !== whatsappColumns.length) throw new Error("Map each WhatsApp number to a different column.");
      if (new Set(fieldColumns).size !== fieldColumns.length) throw new Error("Map each spreadsheet column to only one CRM field.");
      const rows = parsed.rows.map(raw => ({
        rowNumber: raw.rowNumber,
        ...Object.fromEntries(BULK_FIELDS.map(field => [field.key, mapping[field.key] ? raw.cells[mapping[field.key]!] || "" : ""])),
        extraPhones: extraPhoneColumns.filter(Boolean).map(column => raw.cells[column] || ""),
        extraWhatsapps: extraWhatsappColumns.filter(Boolean).map(column => raw.cells[column] || ""),
        extraEmails: extraEmailColumns.filter(Boolean).map(column => raw.cells[column] || ""),
        extraContacts: extraContactColumns.map(person => ({ name: raw.cells[person.name] || "", phone: raw.cells[person.phone] || "", whatsapp: raw.cells[person.whatsapp || ""] || "", email: raw.cells[person.email || ""] || "" })),
      })) as BulkRow[];
      for (const row of rows) {
        if (BULK_FIELDS.some(field => field.key !== "service" && row[field.key].trim()) || [...(row.extraPhones ?? []), ...(row.extraWhatsapps ?? []), ...(row.extraEmails ?? [])].some(value => value.trim()) || row.extraContacts?.some(person => person.name.trim() || person.phone.trim() || person.whatsapp?.trim() || person.email?.trim())) row.service ||= defaultService.trim();
      }
      const data = await requestBulkImport({ action: "PREVIEW", reuseExisting: reuse, folderId: folderId || undefined, ...(campaignId ? { campaignId } : {}), fileName: parsed.fileName, rows });
      setReuseExisting(reuse); setPreview(data.rows); setStep(3); setPage(1); setSearch(""); setFilter("all");
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to validate this upload."); }
    finally { busyRef.current = false; setBusy(false); }
  }

  async function commit() {
    if (!parsed || busyRef.current) return;
    busyRef.current = true; setBusy(true); setImporting(true); setError(""); setProgress(0);
    const ready = preview.filter(row => !row.errors.length && !row.duplicateReasons.length);
    const completed: BulkResult[] = preview.filter(row => row.errors.length || row.duplicateReasons.length).map(row => ({
      ...row, outcome: row.errors.length ? "FAILED" : "SKIPPED", reason: [...row.errors, ...row.duplicateReasons].join(" "),
    }));
    let offset = 0;
    try {
      for (; offset < ready.length; offset += BULK_BATCH_SIZE) {
        const data: { results: BulkResult[] } = await requestBulkImport({ action: "COMMIT", reuseExisting, folderId: folderId || undefined, ...(campaignId ? { campaignId } : {}), fileName: parsed.fileName, rows: ready.slice(offset, offset + BULK_BATCH_SIZE) });
        completed.push(...data.results); setResults([...completed]);
        setProgress(Math.min(offset + BULK_BATCH_SIZE, ready.length));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import connection interrupted.";
      setError(`${message} Import stopped. Completed batches were saved. Check Data before starting another import; duplicates will be checked again.`);
      completed.push(...ready.slice(offset).map(row => ({ ...row, outcome: "FAILED" as const, reason: "Import not confirmed or not attempted. Check Data before retrying." })));
    } finally {
      setResults(completed.sort((a, b) => a.rowNumber - b.rowNumber)); setStep(4); setPage(1); setSearch(""); setFilter("all");
      busyRef.current = false; setBusy(false); setImporting(false);
    }
  }

  function downloadFailed() {
    const blob = new Blob([bulkResultsCsv(results.filter(row => row.outcome === "FAILED"))], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = "bulk-data-failed.csv"; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const invalid = preview.filter(row => row.errors.length).length;
  const duplicates = preview.filter(row => !row.errors.length && row.duplicateReasons.length).length;
  const readyCount = preview.length - invalid - duplicates;
  const imported = results.filter(row => row.outcome === "IMPORTED").length;
  const failed = results.filter(row => row.outcome === "FAILED").length;
  const unused = parsed?.headers.filter(header => !fieldColumns.includes(header) && !whatsappColumns.includes(header) && !extraContactColumns.some(person => person.whatsapp === header)) || [];
  const columnSample = (column?: string) => column && parsed ? parsed.rows.slice(0, 3).map(row => row.cells[column] || "(empty)").join(" · ") : "";
  const columnSelect = (label: string, value: string, onChange: (value: string) => void, headers = parsed?.headers, used = fieldColumns) => <label className="block text-xs font-semibold text-slate-700">
    {label}
    <select aria-label={`Map ${label}`} className={`${inputClass} mt-1`} disabled={busy} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">— Not mapped —</option>
      {headers?.map(header => <option key={header} value={header} disabled={header !== value && used.includes(header)}>{header}</option>)}
    </select>
    <span className="mt-1 block truncate font-normal text-slate-500" title={columnSample(value) || undefined}>{columnSample(value) || "No column selected"}</span>
  </label>;
  // Keep a suggested column selectable even when its cells are not numbers.
  const whatsappSelect = (label: string, value: string, onChange: (value: string) => void, used = whatsappColumns) =>
    columnSelect(label, value, onChange, parsed?.headers.filter(header => header === value || phoneColumns.includes(header)), used);
  const displayRows = step === 4 ? results : preview;
  const hasExtraPhones = displayRows.some(row => row.extraPhones?.length);
  const hasExtraWhatsapps = displayRows.some(row => row.extraWhatsapps?.length);
  const hasExtraEmails = displayRows.some(row => row.extraEmails?.length);
  const hasExtraContacts = displayRows.some(row => row.extraContacts?.length);
  const filtered = displayRows.filter(row => {
    const status = "outcome" in row ? row.outcome : row.errors.length ? "FAILED" : row.duplicateReasons.length ? "SKIPPED" : "READY";
    return (filter === "all" || filter === status) && [...Object.values(row), ...(row.extraContacts ?? []).flatMap(person => [person.name, person.phone, person.whatsapp, person.email])].join(" ").toLowerCase().includes(search.toLowerCase());
  });
  const pages = Math.max(1, Math.ceil(filtered.length / 50));
  const shownPage = Math.min(page, pages);

  if (authLoading) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!canImport) return <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">Your account does not have permission to upload bulk Data records.</p>;

  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-slate-900">Bulk Data Import<PageHelp page="bulk-import" /></h1>
        <p className="text-sm text-slate-500">{campaignId ? "Import spreadsheet records directly into this campaign and Data. Review everything before importing." : "Upload a local spreadsheet and save new records to Data. Review everything before importing."}</p></div>
      <Link href={folderId ? `/data?folderId=${encodeURIComponent(folderId)}` : "/data"} className={secondaryClass} aria-disabled={importing} onClick={event => { if (importing) event.preventDefault(); }}>View Data</Link>
    </div>
    {campaignId ? <section className="rounded-xl border border-violet-200 bg-violet-50 p-4">
      <p className="text-sm font-semibold text-violet-700">Campaign: {targetCampaign?.id === campaignId ? targetCampaign.name : campaignError ? "Unavailable" : "Loading…"}</p>
      <p className="mt-1 text-xs text-slate-600">Imported records will be added to this campaign automatically and remain available in Data.</p>
      {campaignError && <p role="alert" className="mt-2 text-sm text-rose-700">{campaignError}</p>}
      <Link href={`/campaigns/${encodeURIComponent(campaignId)}`} className="mt-2 inline-flex text-xs font-semibold text-violet-700 underline" aria-disabled={importing} onClick={event => { if (importing) event.preventDefault(); }}>← Back to campaign</Link>
    </section> : <DataFolders value={folderId} onChange={setFolderId} ownOnly disabled={busy || step !== 1} />}
    <ol className="grid grid-cols-2 gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-xs font-semibold sm:grid-cols-4">
      {["Upload file", "Map columns", "Review & confirm", "Import report"].map((label, index) => <li key={label} aria-current={step === index + 1 ? "step" : undefined} className={`rounded-xl p-3 text-center ${step === index + 1 ? "bg-indigo-600 text-white" : "bg-slate-50 text-slate-500"}`}>{index + 1}. {label}</li>)}
    </ol>
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}

    {step === 1 && <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
      <FileSpreadsheet className="mx-auto h-12 w-12 text-indigo-500" />
      <h2 className="mt-3 text-lg font-semibold">Choose an Excel or CSV file</h2>
      <p className="mt-2 text-sm text-slate-500">.xlsx, .xls or .csv · Up to {BULK_MAX_BYTES / 1024 / 1024} MB / {BULK_MAX_ROWS.toLocaleString()} data rows · First populated row contains column headings.</p>
      <p className="mt-2 text-sm text-slate-500">Using Google Sheets? Download the sheet as Excel (.xlsx) or CSV (.csv), then upload it here.</p>
      <label className={`mt-5 inline-flex cursor-pointer items-center gap-2 ${buttonClass}`}><Upload className="h-4 w-4" />{busy ? "Reading file…" : "Choose local file"}
        <input aria-label="Upload Excel or CSV" type="file" accept={BULK_FILE_ACCEPT} disabled={busy || !campaignReady || (!folderId && !campaignId)} className="sr-only" onChange={event => { const selected = event.target.files?.[0]; if (selected) void parseFile(selected); event.target.value = ""; }} />
      </label>
    </section>}

    {step === 2 && parsed && <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5">
      <div><h2 className="font-bold">Map columns — {parsed.fileName}</h2><p className="text-sm text-slate-500">{parsed.rows.length.toLocaleString()} rows. Recognized headings are suggested. Check the samples and choose unmapped fields manually.</p></div>
      {parsed.sheetNames.length > 1 && <label className="block text-sm font-semibold">Worksheet<select className={`${inputClass} mt-1 max-w-md`} disabled={busy} value={parsed.sheetName} onChange={event => { if (file) void parseFile(file, event.target.value); }}>{parsed.sheetNames.map(name => <option key={name}>{name}</option>)}</select></label>}
      <form key={`${parsed.sheetName}-${parsed.headerRow}`} className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        if (file) void parseFile(file, parsed.sheetName, Number(form.get("headerRow")));
      }}>
        <label className="block text-xs font-semibold text-slate-700">Column headings are on row
          <input name="headerRow" aria-label="Header row number" type="number" min={1} max={BULK_MAX_ROWS + 1} required defaultValue={parsed.headerRow} disabled={busy} className={`${inputClass} mt-1 max-w-40`} />
        </label>
        <button type="submit" className={secondaryClass} disabled={busy}>Read this header row</button>
        <p className="w-full text-xs text-slate-500">If your file starts with a title or merged cells, select the row containing Company, Phone, Email and other headings.</p>
      </form>
      {!!parsed.warnings?.length && <div role="status" className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{parsed.warnings.map((warning, index) => <p key={index}>{warning}</p>)}</div>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{BULK_FIELDS.map(field => <Fragment key={field.key}>
        <div className="relative">
          {(field.key === "whatsappNumber" ? whatsappSelect : columnSelect)(field.label, mapping[field.key] || "", value => setMapping(current => ({ ...current, [field.key]: value })))}
          {field.key === "contactName" && extraContactColumns.length < MAX_EXTRA_CONTACTS && <button type="button" disabled={busy} className={addClass}
            onClick={() => setExtraContactColumns(current => [...current, { name: "", phone: "", whatsapp: "", email: "" }])}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add contact person</button>}
          {field.key === "phone" && extraPhoneColumns.length < MAX_EXTRA_PHONES && <button type="button" disabled={busy} className={addClass}
            onClick={() => setExtraPhoneColumns(current => [...current, ""])}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add additional number</button>}
          {field.key === "whatsappNumber" && extraWhatsappColumns.length < MAX_EXTRA_PHONES && <button type="button" disabled={busy} className={addClass}
            onClick={() => setExtraWhatsappColumns(current => [...current, ""])}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add WhatsApp number</button>}
          {field.key === "email" && extraEmailColumns.length < MAX_EXTRA_PHONES && <button type="button" disabled={busy} className={addClass}
            onClick={() => setExtraEmailColumns(current => [...current, ""])}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add additional email</button>}
        </div>
        {field.key === "whatsappNumber" && extraWhatsappColumns.map((column, index) => <div key={`whatsapp-${index}`} className="relative">
          {whatsappSelect(`WhatsApp Number ${index + 2}`, column, value => setExtraWhatsappColumns(current => current.map((old, position) => position === index ? value : old)))}
          <button type="button" disabled={busy} aria-label={`Remove WhatsApp Number ${index + 2}`} className={removeClass}
            onClick={() => setExtraWhatsappColumns(current => current.filter((_, position) => position !== index))}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Remove</button>
        </div>)}
        {field.key === "email" && extraEmailColumns.map((column, index) => <div key={`email-${index}`} className="relative">
          {columnSelect(`Email ${index + 2}`, column, value => setExtraEmailColumns(current => current.map((old, position) => position === index ? value : old)))}
          <button type="button" disabled={busy} aria-label={`Remove Email ${index + 2}`} className={removeClass}
            onClick={() => setExtraEmailColumns(current => current.filter((_, position) => position !== index))}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Remove</button>
        </div>)}
        {field.key === "phone" && <>
          {extraPhoneColumns.map((column, index) => <div key={`phone-${index}`} className="relative">
            {columnSelect(`Mobile Number ${index + 2}`, column, value => setExtraPhoneColumns(current => current.map((old, position) => position === index ? value : old)))}
            <button type="button" disabled={busy} aria-label={`Remove Mobile Number ${index + 2}`} className={removeClass}
              onClick={() => setExtraPhoneColumns(current => current.filter((_, position) => position !== index))}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Remove</button>
          </div>)}
          {extraContactColumns.map((person, index) => <div key={`person-${index}`} className="relative grid grid-cols-1 gap-4 rounded-xl border border-slate-200 p-3 sm:grid-cols-2 md:col-span-2 xl:col-span-3 xl:grid-cols-4">
            {([["name", "Name"], ["phone", "Mobile"], ["whatsapp", "WhatsApp"], ["email", "Email"]] as const).map(([part, label]) => {
              const change = (value: string) => setExtraContactColumns(current => current.map((old, position) => position === index ? { ...old, [part]: value } : old));
              const fieldLabel = `Contact Person ${index + 2} ${label}`;
              // A person's WhatsApp may share any number column.
              return <div key={part}>{part === "whatsapp" ? whatsappSelect(fieldLabel, person.whatsapp || "", change, []) : columnSelect(fieldLabel, person[part] || "", change)}</div>;
            })}
            <button type="button" disabled={busy} aria-label={`Remove Contact Person ${index + 2}`} className={`${removeClass} right-3 top-3`}
              onClick={() => setExtraContactColumns(current => current.filter((_, position) => position !== index))}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Remove</button>
          </div>)}
        </>}
      </Fragment>)}</div>
      <label className="block max-w-md text-xs font-semibold text-slate-700">Default service for rows without a service
        <input className={`${inputClass} mt-1`} disabled={busy} value={defaultService} maxLength={4000} onChange={event => setDefaultService(event.target.value)} />
      </label>
      {unused.length > 0 && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">These columns will not be imported: {unused.join(", ")}. Choose a field above if they contain information you need.</p>}
      <div className="flex flex-wrap justify-end gap-2"><button className={secondaryClass} disabled={busy} onClick={() => { setStep(1); setError(""); }}>Choose another file</button>
        <button className={buttonClass} disabled={busy || !defaultService.trim()} onClick={() => void makePreview()}>{busy ? "Validating…" : "Preview & check duplicates"}</button></div>
    </section>}

    {step >= 3 && <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">{[
        ["Total records", preview.length], ["Ready for this folder", readyCount], ["Duplicate records", duplicates],
        ["Invalid records", invalid], ["Successfully imported", imported], ["Failed records", failed],
      ].map(([label, value]) => <div key={label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs font-semibold text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold text-slate-900">{Number(value).toLocaleString()}</p></div>)}</div>
      {step === 3 && <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold">Review before importing</h2>
        <p className="text-sm text-slate-600">{reuseExisting ? "Existing companies with one matching name will be reused to save Data into this folder. Existing company and contact details stay unchanged. Companies already in this folder, ambiguous matches and repeated rows in this file are skipped." : "Existing CRM companies, phone numbers and emails are skipped by default. If you want existing companies saved as Data in this folder, choose Use existing companies below."}</p>
        {readyCount === 0 && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Nothing is ready to import: {duplicates.toLocaleString()} duplicates and {invalid.toLocaleString()} invalid rows. {reuseExisting ? "Review duplicates and correct invalid fields before previewing again." : "Use existing companies to import matching CRM companies into this folder, or review invalid rows to correct their fields."}</p>}
        {!reuseExisting && duplicates > 0 && <button className={secondaryClass} disabled={busy} onClick={() => void makePreview(true)}>{busy ? "Checking folder…" : "Use existing companies & preview again"}</button>}
        {reuseExisting && <button className={secondaryClass} disabled={busy} onClick={() => void makePreview(false)}>Skip existing companies & preview again</button>}
        <div className="flex flex-wrap gap-2">
          <button className={secondaryClass} disabled={busy} onClick={() => { setStep(2); setError(""); }}>Back to mapping</button>
          <button className={secondaryClass} disabled={busy} onClick={() => { setFilter("SKIPPED"); setPage(1); }}>Review duplicates ({duplicates})</button>
          {invalid > 0 && <button className={secondaryClass} disabled={busy} onClick={() => { setFilter("FAILED"); setPage(1); }}>Review invalid rows ({invalid})</button>}
          <button className={buttonClass} disabled={busy || readyCount === 0} onClick={() => void commit()}>{importing ? "Importing…" : `Confirm & import ${readyCount.toLocaleString()} records into ${campaignId ? "campaign" : "folder"}`}</button>
        </div>
        {importing && <div role="status" aria-live="polite"><p className="mb-2 text-sm text-indigo-700">Processed {progress.toLocaleString()} of {readyCount.toLocaleString()} new records. Keep this page open.</p><progress aria-label="Import progress" className="h-3 w-full accent-indigo-600" value={progress} max={readyCount || 1} /></div>}
      </section>}
      {step === 4 && <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="font-bold">Import report</h2>
        <p role="status" className="text-sm text-slate-600">{imported.toLocaleString()} imported · {results.filter(row => row.outcome === "SKIPPED").length.toLocaleString()} skipped · {failed.toLocaleString()} failed or unconfirmed.</p>
        <div className="flex flex-wrap gap-2">{campaignId && <Link href={`/campaigns/${encodeURIComponent(campaignId)}`} className={buttonClass}>View campaign records</Link>}<Link href={folderId ? `/data?folderId=${encodeURIComponent(folderId)}` : "/data"} className={buttonClass}>View imported Data</Link>
          {failed > 0 && <button className={secondaryClass} onClick={downloadFailed}><Download className="mr-2 inline h-4 w-4" />Download failed records CSV</button>}
          <button className={secondaryClass} onClick={() => { setStep(1); setFile(null); setParsed(null); setPreview([]); setResults([]); setError(""); setProgress(0); }}>Start new import</button>
        </div>
      </section>}

      <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap gap-3"><input aria-label="Search import preview" type="search" placeholder="Search all rows…" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} className={`${inputClass} max-w-sm`} />
          <select aria-label="Filter import records" className={`${inputClass} max-w-xs`} value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}>
            <option value="all">All records</option>{step === 3 ? <option value="READY">Valid new records</option> : <option value="IMPORTED">Imported records</option>}
            <option value="SKIPPED">Duplicates / skipped</option><option value="FAILED">Invalid / failed</option>
          </select></div>
        <p className="text-xs text-slate-500">{filtered.length.toLocaleString()} matching records. Preview includes every mapped field; scroll horizontally to see more. Search and filters only change the display.</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="border-b bg-slate-50 text-slate-500"><tr>
          <th className="px-3 py-3">Row</th><th className="px-3 py-3">Status / reasons</th>{BULK_FIELDS.map(field => <Fragment key={field.key}><th className="whitespace-nowrap px-3 py-3">{field.label}</th>{field.key === "phone" && hasExtraPhones && <th className="whitespace-nowrap px-3 py-3">Additional Numbers</th>}{field.key === "phone" && hasExtraContacts && <th className="whitespace-nowrap px-3 py-3">Additional Contacts</th>}{field.key === "whatsappNumber" && hasExtraWhatsapps && <th className="whitespace-nowrap px-3 py-3">Additional WhatsApp</th>}{field.key === "email" && hasExtraEmails && <th className="whitespace-nowrap px-3 py-3">Additional Emails</th>}</Fragment>)}
        </tr></thead><tbody className="divide-y divide-slate-100">
          {filtered.slice((shownPage - 1) * 50, shownPage * 50).map(row => {
            const status = "outcome" in row ? row.outcome : row.errors.length ? "FAILED" : row.duplicateReasons.length ? "SKIPPED" : "READY";
            const reason = "reason" in row ? row.reason : [...row.errors, ...row.duplicateReasons].join(" ");
            return <tr key={row.rowNumber} className="align-top hover:bg-slate-50"><td className="px-3 py-3">{row.rowNumber}</td>
              <td className="min-w-64 px-3 py-3"><span className={`font-semibold ${status === "FAILED" ? "text-rose-700" : status === "SKIPPED" ? "text-amber-700" : "text-emerald-700"}`}>{status === "FAILED" && step === 3 ? "INVALID" : status}</span><p className="mt-1 text-slate-500">{reason}</p></td>
              {BULK_FIELDS.map(field => <Fragment key={field.key}><td className="min-w-40 max-w-xs whitespace-pre-wrap break-words px-3 py-3">{row[field.key] || (field.key === "companyName" ? "Company not provided" : field.key === "contactName" ? "Name not provided" : field.key === "phone" ? "Phone number not provided" : "—")}</td>{field.key === "phone" && hasExtraPhones && <td className="min-w-40 whitespace-pre-wrap px-3 py-3">{row.extraPhones?.join("\n") || "—"}</td>}{field.key === "phone" && hasExtraContacts && <td className="min-w-48 whitespace-pre-wrap px-3 py-3">{row.extraContacts?.map(person => [person.name || "Name not provided", person.phone, person.whatsapp && `WhatsApp ${person.whatsapp}`, person.email].filter(Boolean).join(" · ")).join("\n") || "—"}</td>}{field.key === "whatsappNumber" && hasExtraWhatsapps && <td className="min-w-40 whitespace-pre-wrap px-3 py-3">{row.extraWhatsapps?.join("\n") || "—"}</td>}{field.key === "email" && hasExtraEmails && <td className="min-w-40 whitespace-pre-wrap px-3 py-3">{row.extraEmails?.join("\n") || "—"}</td>}</Fragment>)}
            </tr>;
          })}
          {!filtered.length && <tr><td colSpan={BULK_FIELDS.length + 2 + Number(hasExtraPhones) + Number(hasExtraWhatsapps) + Number(hasExtraEmails) + Number(hasExtraContacts)} className="p-6 text-center text-slate-500">No matching records.</td></tr>}
        </tbody></table></div>
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500"><button className={secondaryClass} disabled={shownPage <= 1} onClick={() => setPage(shownPage - 1)}>Previous</button><span>Page {shownPage} of {pages}</span><button className={secondaryClass} disabled={shownPage >= pages} onClick={() => setPage(shownPage + 1)}>Next</button></div>
      </section>
    </>}
  </div>;
}
