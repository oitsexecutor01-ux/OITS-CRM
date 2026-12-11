"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";
import { PageHelp } from "@/components/PageHelp";
import { ServicePicker } from "@/components/ServicePicker";

import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bot,
  MessageSquare,
  Phone,
  CheckCircle2,
  XCircle,
  Sparkles,
  AlertCircle,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { formatDateTime } from "@/lib/utils";

interface PendingRecord {
  id: string;
  externalEventId: string;
  channel: "WHATSAPP" | "PHONE";
  senderName?: string | null;
  phone: string;
  email?: string | null;
  companyName?: string | null;
  summary: string;
  transcript?: string | null;
  outcome?: string | null;
  status: "PENDING" | "ENTERED_CRM" | "REJECTED";
  destination?: "LEAD" | "ENQUIRY" | "CLIENT" | null;
  matchedCompanyId?: string | null;
  matchedContactId?: string | null;
  createdAt: string;
  reviewedBy?: { name: string } | null;
}

export default function OculixPendingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [records, setRecords] = useState<PendingRecord[]>([]);
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [statusFilter, setStatusFilter] = useState("PENDING");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Review / Enter to CRM modal
  const [selected, setSelected] = useState<PendingRecord | null>(null);
  const [destination, setDestination] = useState<"LEAD" | "ENQUIRY" | "CLIENT">("ENQUIRY");
  const [matchedCompanyId, setMatchedCompanyId] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [service, setService] = useState("");
  const [requirement, setRequirement] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadRecords = useCallback(async () => {
    try {
      const res = await fetch(`/api/oculix-pending?status=${statusFilter}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load AI records.");
      setRecords(json.records || []);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load AI records.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);
  useLiveRefresh(["data", "activities"], () => loadRecords());


  useEffect(() => {
    void Promise.resolve().then(() => loadRecords());
    fetch("/api/companies")
      .then((r) => (r.ok ? r.json() : { companies: [] }))
      .then((d) => setCompanies(d.companies || []))
      .catch(() => {});
  }, [loadRecords]);

  if (user && user.role !== "FOUNDER_ADMIN") {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
        Only Founder / Admin can review Oculix AI Pending Records.
      </div>
    );
  }

  const simulateIncoming = async (channel: "WHATSAPP" | "PHONE") => {
    setError("");
    try {
      const res = await fetch("/api/oculix-pending", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to simulate incoming record.");
      setStatusFilter("PENDING");
      void loadRecords();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to simulate incoming record.");
    }
  };

  const handleReject = async (id: string) => {
    if (!confirm("Reject this pending AI conversation record?")) return;
    setError("");
    try {
      const res = await fetch(`/api/oculix-pending/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "REJECT" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to reject record.");
      void loadRecords();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reject record.");
    }
  };

  const openEnterModal = (rec: PendingRecord) => {
    setSelected(rec);
    setDestination("ENQUIRY");
    setMatchedCompanyId(rec.matchedCompanyId || "");
    setCompanyName(rec.companyName || "");
    setContactName(rec.senderName || "");
    setService("");
    setRequirement(rec.summary);
    setConfirmed(false);
    setFormError(null);
  };

  const handleEnterToCrm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/oculix-pending/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ENTER_TO_CRM",
          destination,
          matchedCompanyId: matchedCompanyId || null,
          matchedContactId: selected.matchedContactId || null,
          companyName,
          contactName,
          service,
          requirement,
          confirmed,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Failed to enter record to CRM.");
        return;
      }
      setSelected(null);
      if (destination === "ENQUIRY") {
        router.push(`/enquiries/${json.createdRecordId}`);
      } else if (destination === "CLIENT") {
        router.push(`/clients/${json.createdRecordId}`);
      } else {
        router.push("/leads");
      }
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const visibleRows = records.filter(row => matchesSearch(search, row.senderName, row.companyName, row.phone, row.email, row.summary, row.outcome, row.channel, row.status));

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Oculix AI Pending Records<PageHelp page="oculix" /></h1>
          <p className="text-sm text-slate-500">
            Review incoming WhatsApp and AI Phone conversations before entering them into the CRM.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => simulateIncoming("WHATSAPP")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Simulate WhatsApp (Sandbox)
          </button>
          <button
            type="button"
            onClick={() => simulateIncoming("PHONE")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Simulate AI Call (Sandbox)
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 rounded-2xl border border-slate-200 bg-white p-4">
        {["PENDING", "ENTERED_CRM", "REJECTED", "ALL"].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setStatusFilter(s)}
            className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              statusFilter === s
                ? "bg-indigo-600 text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            {s.replace("_", " ")}
          </button>
        ))}
      </div>

      <SearchBox value={search} onChange={setSearch} label="Search oculix" placeholder="Name, company, phone, email or summary…" />
      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
          <button type="button" onClick={() => void loadRecords()} className="ml-3 font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      ) : visibleRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-14 text-center">
          <Bot className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">{search ? "No AI records match your search." : "No AI records in this view."}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleRows.map((rec) => (
            <div
              key={rec.id}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${
                        rec.channel === "WHATSAPP"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-sky-50 text-sky-700"
                      }`}
                    >
                      {rec.channel === "WHATSAPP" ? (
                        <MessageSquare className="h-3 w-3" />
                      ) : (
                        <Phone className="h-3 w-3" />
                      )}
                      {rec.channel}
                    </span>
                    <span className="text-base font-bold text-slate-900">
                      {rec.senderName || rec.phone}
                    </span>
                    {rec.companyName && (
                      <span className="text-xs font-medium text-slate-500">
                        • {rec.companyName}
                      </span>
                    )}
                    {rec.matchedCompanyId && (
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        Matched Existing Company
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Phone: {rec.phone} • Received {formatDateTime(rec.createdAt)}
                  </div>
                </div>

                {rec.status === "PENDING" ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleReject(rec.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={() => openEnterModal(rec)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Enter to CRM
                    </button>
                  </div>
                ) : (
                  <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                    {rec.status.replace("_", " ")}
                    {rec.destination ? ` → ${rec.destination}` : ""}
                  </span>
                )}
              </div>

              <div className="rounded-xl bg-slate-50 p-3.5 text-sm text-slate-800">
                {rec.summary}
              </div>
              {rec.outcome && (
                <p className="text-xs font-medium text-emerald-700">AI Outcome: {rec.outcome}</p>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => { if (!submitting) setSelected(null); }}
        title="Enter AI Record to CRM"
        subtitle="Choose destination, match existing company or create new, and confirm before saving."
      >
        {selected && (
          <form onSubmit={handleEnterToCrm} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Destination *
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { key: "LEAD", label: "Data Collection" },
                  { key: "ENQUIRY", label: "Enquiry" },
                  { key: "CLIENT", label: "Client" },
                ].map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setDestination(d.key as typeof destination)}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                      destination === d.key
                        ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                        : "border-slate-200 text-slate-600"
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Match Existing Company (optional)
              </label>
              <select
                value={matchedCompanyId}
                onChange={(e) => setMatchedCompanyId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Create New Company (or auto-match by name)</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Company Name
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  disabled={Boolean(matchedCompanyId)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Contact Name
                </label>
                <input
                  type="text"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            {destination !== "LEAD" && (
              <>
                <div>
                  <ServicePicker value={service} onChange={setService} />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Requirement / Scope
                  </label>
                  <textarea
                    rows={2}
                    value={requirement}
                    onChange={(e) => setRequirement(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
              </>
            )}

            <label className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900 cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5"
                required
              />
              <span>
                <AlertCircle className="inline h-3.5 w-3.5 mr-1" />
                I confirm saving this AI conversation into the CRM as a {destination}.
              </span>
            </label>

            {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !confirmed}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? "Saving..." : "Confirm & Save to CRM"}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
