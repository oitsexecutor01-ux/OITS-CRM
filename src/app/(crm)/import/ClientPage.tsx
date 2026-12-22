"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { SearchBox } from "@/components/SearchBox";
import { matchesSearch, searchIndexedRows } from "@/lib/search";

import { useCallback, useEffect, useState } from "react";
import {
  FileSpreadsheet,
  Upload,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  History,
} from "lucide-react";
import { formatDateTime } from "@/lib/utils";

const CRM_FIELDS = [
  { key: "companyName", label: "Company Name" },
  { key: "contactName", label: "Contact Name" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email" },
  { key: "city", label: "City" },
  { key: "industry", label: "Industry" },
  { key: "source", label: "Source" },
  { key: "consentStatus", label: "Consent Status" },
  { key: "notes", label: "Notes" },
] as const;

interface PreviewRow {
  rowNumber: number;
  companyName: string;
  contactName: string;
  phone: string;
  email: string;
  city: string;
  industry: string;
  source: string;
  consentStatus?: "OPTED_IN" | "PENDING" | "OPTED_OUT" | "UNKNOWN";
  notes: string;
  validationErrors?: string[];
  hasDuplicate?: boolean;
  duplicateReasons?: string[];
  matchedCompanyId?: string | null;
  matchedContactId?: string | null;
  action: "ADD" | "UPDATE" | "SKIP" | "REJECT";
}

interface ImportBatchRow {
  id: string;
  fileName: string;
  totalRows: number;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  rejectedCount: number;
  createdAt: string;
  importedBy: { name: string; email: string };
}

function normalizeConsent(val: string): "OPTED_IN" | "PENDING" | "OPTED_OUT" | "UNKNOWN" {
  const v = val.trim().toUpperCase();
  if (v === "OPTED_IN" || v === "YES" || v === "OPT IN" || v === "TRUE") return "OPTED_IN";
  if (v === "OPTED_OUT" || v === "NO" || v === "OPT OUT" || v === "FALSE") return "OPTED_OUT";
  if (v === "PENDING") return "PENDING";
  return "UNKNOWN";
}

export default function ImportPage() {
  const [search, setSearch] = useState("");
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [previewRows, setPreviewRows] = useState<PreviewRow[]>([]);
  const [report, setReport] = useState<{
    batch: ImportBatchRow;
    rowResults: Array<{
      rowNumber: number;
      companyName: string;
      outcome: string;
      reason?: string;
    }>;
  } | null>(null);

  const [history, setHistory] = useState<ImportBatchRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await fetch("/api/imports", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        setHistory(json.batches || []);
      }
    } catch {
      // Ignore transient history refresh failures.
    }
  }, []);
  useLiveRefresh(["imports", "data", "companies"], () => loadHistory());


  useEffect(() => {
    void Promise.resolve().then(() => loadHistory());
  }, [loadHistory]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/imports/parse", {
        method: "POST",
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to parse file.");
        return;
      }
      setFileName(json.fileName);
      setHeaders(json.headers);
      setRawRows(json.rows);
      setMapping(json.suggestedMapping || {});
      setStep(2);
    } catch {
      setError("Network error while uploading file.");
    } finally {
      setLoading(false);
    }
  };

  const runDuplicateCheck = async (rowsToCheck?: PreviewRow[]) => {
    setLoading(true);
    setError(null);
    try {
      const payloadRows =
        rowsToCheck ??
        rawRows.map((raw, idx) => ({
          rowNumber: idx + 1,
          companyName: mapping.companyName ? raw[mapping.companyName] || "" : "",
          contactName: mapping.contactName ? raw[mapping.contactName] || "" : "",
          phone: mapping.phone ? raw[mapping.phone] || "" : "",
          email: mapping.email ? raw[mapping.email] || "" : "",
          city: mapping.city ? raw[mapping.city] || "" : "",
          industry: mapping.industry ? raw[mapping.industry] || "" : "",
          source: (mapping.source ? raw[mapping.source] : "") || "Excel Import",
          consentStatus: mapping.consentStatus
            ? normalizeConsent(raw[mapping.consentStatus] || "")
            : ("UNKNOWN" as const),
          notes: mapping.notes ? raw[mapping.notes] || "" : "",
        }));

      const res = await fetch("/api/imports/check-duplicates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows: payloadRows }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Duplicate check failed.");
        return;
      }
      setPreviewRows(json.rows);
      setStep(3);
    } catch {
      setError("Network error during duplicate check.");
    } finally {
      setLoading(false);
    }
  };

  const updatePreviewCell = (idx: number, field: keyof PreviewRow, value: string) => {
    setPreviewRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: value } : row))
    );
  };

  const handleCommit = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/imports/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName,
          rows: previewRows,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Import failed.");
        return;
      }
      setReport(json);
      setStep(4);
      loadHistory();
    } catch {
      setError("Network error while committing import.");
    } finally {
      setLoading(false);
    }
  };

  const visiblePreviewRows = searchIndexedRows(previewRows, search, row => [row.companyName, row.contactName, row.phone, row.email, row.city, row.industry, row.source, row.rowNumber, row.action, row.validationErrors, row.duplicateReasons]);
  const visibleHistory = history.filter(row => matchesSearch(search, row.fileName, row.importedBy.name, row.importedBy.email, row.createdAt));
  const visibleResults = report?.rowResults.filter(row => matchesSearch(search, row.rowNumber, row.companyName, row.outcome, row.reason)) || [];
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Excel / CSV Import<PageHelp page="import" /></h1>
          <p className="text-sm text-slate-500">
            Upload spreadsheets, map columns, edit preview data, review duplicates, and track import reports.
          </p>
        </div>
        {step > 1 && (
          <button
            type="button"
            onClick={() => {
              setStep(1);
              setReport(null);
              setError(null);
            }}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Start New Import
          </button>
        )}
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-4 gap-2 rounded-2xl border border-slate-200 bg-white p-3 text-xs font-semibold">
        {[
          { num: 1, label: "1. Upload File" },
          { num: 2, label: "2. Map Columns" },
          { num: 3, label: "3. Preview & Duplicates" },
          { num: 4, label: "4. Import Report" },
        ].map((s) => (
          <div
            key={s.num}
            className={`rounded-xl px-3 py-2 text-center ${
              step === s.num
                ? "bg-indigo-600 text-white"
                : step > s.num
                ? "bg-emerald-50 text-emerald-700"
                : "bg-slate-50 text-slate-400"
            }`}
          >
            {s.label}
          </div>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* Step 1: Upload */}
      {step === 1 && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <FileSpreadsheet className="mx-auto h-12 w-12 text-indigo-500" />
          <h2 className="mt-3 text-base font-semibold text-slate-900">
            Upload Excel (.xlsx, .xls) or CSV (.csv)
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Max 5 MB, up to 2,000 rows. Contacts without consent info default to Unknown.
          </p>
          <label className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition">
            <Upload className="h-4 w-4" />
            {loading ? "Parsing file..." : "Choose File"}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileUpload}
              disabled={loading}
              className="hidden"
            />
          </label>
        </div>
      )}

      {/* Step 2: Column Mapping */}
      {step === 2 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Map Columns — {fileName} ({rawRows.length} rows)
            </h2>
            <p className="text-xs text-slate-500">
              Match your spreadsheet columns to OITS CRM fields.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CRM_FIELDS.map((field) => (
              <div key={field.key}>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  {field.label}
                </label>
                <select
                  value={mapping[field.key] || ""}
                  onChange={(e) =>
                    setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="">— Not Mapped —</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => runDuplicateCheck()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {loading ? "Checking..." : "Preview & Check Duplicates"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <SearchBox value={search} onChange={setSearch} label="Search imports" placeholder="Company, contact, phone, file name, uploader or row result…" />
      {step === 3 && <p className="text-xs text-slate-500">Showing {visiblePreviewRows.length} of {previewRows.length} preview rows. Search changes the display only; import processes all reviewed rows.</p>}

      {/* Step 3: Editable Preview & Duplicate Review */}
      {step === 3 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Preview & Duplicate Review ({previewRows.length} rows)
              </h2>
              <p className="text-xs text-slate-500">
                Edit cells inline if needed, then choose Add, Update, or Skip for duplicates.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => runDuplicateCheck(previewRows)}
                disabled={loading}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Re-validate Edits
              </button>
              <button
                type="button"
                onClick={handleCommit}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {loading ? "Importing..." : "Confirm & Import"}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2.5">#</th>
                  <th className="px-3 py-2.5">Company</th>
                  <th className="px-3 py-2.5">Contact</th>
                  <th className="px-3 py-2.5">Phone</th>
                  <th className="px-3 py-2.5">Email</th>
                  <th className="px-3 py-2.5">City</th>
                  <th className="px-3 py-2.5">Status / Duplicate</th>
                  <th className="px-3 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visiblePreviewRows.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-slate-500">No preview rows match your search.</td></tr>}
                {visiblePreviewRows.map(({ row, index: idx }) => (
                  <tr key={row.rowNumber} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2 text-slate-400">{row.rowNumber}</td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.companyName}
                        placeholder="Company not provided"
                        onChange={(e) => updatePreviewCell(idx, "companyName", e.target.value)}
                        className="w-36 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.contactName}
                        placeholder="Name not provided"
                        onChange={(e) => updatePreviewCell(idx, "contactName", e.target.value)}
                        className="w-32 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.phone}
                        placeholder="Phone number not provided"
                        onChange={(e) => updatePreviewCell(idx, "phone", e.target.value)}
                        className="w-28 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.email}
                        onChange={(e) => updatePreviewCell(idx, "email", e.target.value)}
                        className="w-36 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.city}
                        onChange={(e) => updatePreviewCell(idx, "city", e.target.value)}
                        className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                      />
                    </td>
                    <td className="px-3 py-2 max-w-xs">
                      {row.validationErrors && row.validationErrors.length > 0 ? (
                        <span className="inline-flex items-center gap-1 text-rose-600 font-medium">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {row.validationErrors[0]}
                        </span>
                      ) : row.hasDuplicate ? (
                        <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          {row.duplicateReasons?.[0]}
                        </span>
                      ) : (
                        <span className="text-emerald-700 font-medium">Ready</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={row.action}
                        onChange={(e) => updatePreviewCell(idx, "action", e.target.value)}
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-semibold"
                      >
                        <option value="ADD">Add New</option>
                        {(row.matchedCompanyId || row.matchedContactId) && (
                          <option value="UPDATE">Update Existing</option>
                        )}
                        <option value="SKIP">Skip</option>
                        <option value="REJECT">Reject</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Step 4: Import Report */}
      {step === 4 && report && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Import Report — {report.batch.fileName}</h2>
            <p className="text-xs text-slate-500">
              Imported by {report.batch.importedBy.name} on {formatDateTime(report.batch.createdAt)}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-xl bg-emerald-50 p-4 border border-emerald-200">
              <div className="text-xs font-semibold text-emerald-700">Added</div>
              <div className="mt-1 text-2xl font-bold text-emerald-900">
                {report.batch.addedCount}
              </div>
            </div>
            <div className="rounded-xl bg-sky-50 p-4 border border-sky-200">
              <div className="text-xs font-semibold text-sky-700">Updated</div>
              <div className="mt-1 text-2xl font-bold text-sky-900">
                {report.batch.updatedCount}
              </div>
            </div>
            <div className="rounded-xl bg-amber-50 p-4 border border-amber-200">
              <div className="text-xs font-semibold text-amber-700">Skipped</div>
              <div className="mt-1 text-2xl font-bold text-amber-900">
                {report.batch.skippedCount}
              </div>
            </div>
            <div className="rounded-xl bg-rose-50 p-4 border border-rose-200">
              <div className="text-xs font-semibold text-rose-700">Rejected</div>
              <div className="mt-1 text-2xl font-bold text-rose-900">
                {report.batch.rejectedCount}
              </div>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-500">
                <tr>
                  <th className="px-4 py-2">Row</th>
                  <th className="px-4 py-2">Company</th>
                  <th className="px-4 py-2">Outcome</th>
                  <th className="px-4 py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleResults.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-slate-500">No result rows match your search.</td></tr>}
                {visibleResults.map((r) => (
                  <tr key={r.rowNumber}>
                    <td className="px-4 py-2">{r.rowNumber}</td>
                    <td className="px-4 py-2 font-medium text-slate-900">{r.companyName}</td>
                    <td className="px-4 py-2 font-semibold">{r.outcome}</td>
                    <td className="px-4 py-2 text-slate-500">{r.reason || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Import History */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-slate-500" />
          <h2 className="text-base font-semibold text-slate-900">Import History</h2>
        </div>
        {visibleHistory.length === 0 ? (
          <p className="text-sm text-slate-500">No imports recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">File</th>
                  <th className="px-4 py-2.5">Imported By</th>
                  <th className="px-4 py-2.5">Added</th>
                  <th className="px-4 py-2.5">Updated</th>
                  <th className="px-4 py-2.5">Skipped</th>
                  <th className="px-4 py-2.5">Rejected</th>
                  <th className="px-4 py-2.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleHistory.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{b.fileName}</td>
                    <td className="px-4 py-2.5 text-slate-600">{b.importedBy.name}</td>
                    <td className="px-4 py-2.5 font-semibold text-emerald-700">{b.addedCount}</td>
                    <td className="px-4 py-2.5 font-semibold text-sky-700">{b.updatedCount}</td>
                    <td className="px-4 py-2.5 font-semibold text-amber-700">{b.skippedCount}</td>
                    <td className="px-4 py-2.5 font-semibold text-rose-700">{b.rejectedCount}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDateTime(b.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
