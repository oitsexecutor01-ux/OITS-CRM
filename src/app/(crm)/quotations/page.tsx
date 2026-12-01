"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Search, FileText, Send, CheckCircle2, XCircle } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { canEditWork } from "@/lib/work-permissions";
import { hasPermission } from "@/lib/rbac";
import { formatCurrency, formatDate } from "@/lib/utils";

interface QuotationRow {
  id: string;
  quoteRef: string;
  amount: string | number;
  currency: string;
  status: "DRAFT" | "SENT" | "ACCEPTED" | "REJECTED" | "EXPIRED";
  sentDate?: string | null;
  acceptedAt?: string | null;
  notes?: string | null;
  company: { id: string; name: string };
  enquiry: { id: string; title: string; stage: string; ownerId: string | null };
  createdBy: { id: string; name: string };
}

const STATUS_STYLE: Record<QuotationRow["status"], string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  SENT: "bg-indigo-50 text-indigo-700",
  ACCEPTED: "bg-emerald-50 text-emerald-700",
  REJECTED: "bg-rose-50 text-rose-700",
  EXPIRED: "bg-amber-50 text-amber-700",
};

export default function QuotationsPage() {
  const { user } = useAuth();
  const canWrite = user ? hasPermission(user.role, "quotations:write") : false;

  const [quotations, setQuotations] = useState<QuotationRow[]>([]);
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [enquiries, setEnquiries] = useState<
    { id: string; title: string; companyId: string }[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [quoteRef, setQuoteRef] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [enquiryId, setEnquiryId] = useState("");
  const [amount, setAmount] = useState("");
  const [status, setStatus] = useState<QuotationRow["status"]>("SENT");
  const [sentDate, setSentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadQuotations = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter) params.set("status", statusFilter);
      const res = await fetch(`/api/quotations?${params.toString()}`);
      const json = await res.json();
      setQuotations(json.quotations || []);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    void Promise.resolve().then(() => loadQuotations());
  }, [loadQuotations]);

  useEffect(() => {
    Promise.all([
      fetch("/api/companies").then((r) => (r.ok ? r.json() : { companies: [] })),
      fetch("/api/enquiries").then((r) => (r.ok ? r.json() : { enquiries: [] })),
    ])
      .then(([cData, eData]) => {
        setCompanies(cData.companies || []);
        setEnquiries(eData.enquiries || []);
      })
      .catch(() => {});
  }, []);

  const filteredEnquiries = companyId
    ? enquiries.filter((e) => e.companyId === companyId)
    : enquiries;

  const openCreate = () => {
    const firstComp = companies[0]?.id || "";
    const firstEnq = enquiries.find((e) => e.companyId === firstComp) || enquiries[0];
    setQuoteRef("");
    setCompanyId(firstComp);
    setEnquiryId(firstEnq?.id || "");
    setAmount("");
    setStatus("SENT");
    setSentDate(new Date().toISOString().slice(0, 10));
    setNotes("");
    setFormError(null);
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/quotations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          quoteRef: quoteRef || undefined,
          companyId,
          enquiryId,
          amount: Number(amount),
          currency: "INR",
          status,
          sentDate: sentDate || null,
          notes: notes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Failed to create quotation.");
        return;
      }
      setModalOpen(false);
      loadQuotations();
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const updateStatus = async (id: string, nextStatus: QuotationRow["status"]) => {
    await fetch(`/api/quotations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    loadQuotations();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Quotation Tracking</h1>
          <p className="text-sm text-slate-500">
            Track quote references, amounts, sent dates, and acceptance linked to companies and enquiries.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            disabled={enquiries.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
          >
            <Plus className="h-4 w-4" />
            New Quotation
          </button>
        )}
      </div>

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search quote ref, company, enquiry..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700"
        >
          <option value="">All Quotation Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="SENT">Sent</option>
          <option value="ACCEPTED">Accepted</option>
          <option value="REJECTED">Rejected</option>
          <option value="EXPIRED">Expired</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Quote Ref</th>
                <th className="px-5 py-3.5">Company & Enquiry</th>
                <th className="px-5 py-3.5">Amount</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5">Sent / Accepted</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-400">
                    Loading quotations...
                  </td>
                </tr>
              ) : quotations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-12 text-center text-slate-500">
                    <FileText className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    No quotations found.
                  </td>
                </tr>
              ) : (
                quotations.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-mono text-xs font-bold text-slate-900">
                      {q.quoteRef}
                    </td>
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/companies/${q.company.id}`}
                        className="font-semibold text-indigo-600 hover:underline"
                      >
                        {q.company.name}
                      </Link>
                      <div>
                        <Link
                          href={`/enquiries/${q.enquiry.id}`}
                          className="text-xs text-slate-500 hover:text-slate-800"
                        >
                          {q.enquiry.title}
                        </Link>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-bold text-slate-900">
                      {formatCurrency(q.amount, q.currency)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          STATUS_STYLE[q.status]
                        }`}
                      >
                        {q.status}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      <div>Sent: {formatDate(q.sentDate)}</div>
                      {q.acceptedAt && (
                        <div className="text-emerald-700 font-medium">
                          Accepted: {formatDate(q.acceptedAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {canWrite && canEditWork(user, q.enquiry.ownerId) && (
                        <div className="inline-flex items-center gap-1.5">
                          {q.status === "DRAFT" && (
                            <button
                              type="button"
                              onClick={() => updateStatus(q.id, "SENT")}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              <Send className="h-3 w-3" />
                              Mark Sent
                            </button>
                          )}
                          {(q.status === "DRAFT" || q.status === "SENT") && (
                            <>
                              <button
                                type="button"
                                onClick={() => updateStatus(q.id, "ACCEPTED")}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Accept
                              </button>
                              <button
                                type="button"
                                onClick={() => updateStatus(q.id, "REJECTED")}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                              >
                                <XCircle className="h-3 w-3" />
                                Reject
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New Quotation"
        subtitle="Creates a tracked quotation and syncs quoted amount to the enquiry."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Company *</label>
              <select
                value={companyId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setCompanyId(cid);
                  const first = enquiries.find((enq) => enq.companyId === cid);
                  setEnquiryId(first?.id || "");
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                required
              >
                <option value="">Select company</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Enquiry *</label>
              <select
                value={enquiryId}
                onChange={(e) => setEnquiryId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                required
              >
                <option value="">Select enquiry</option>
                {filteredEnquiries.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Quote Ref (auto if blank)
              </label>
              <input
                type="text"
                value={quoteRef}
                onChange={(e) => setQuoteRef(e.target.value)}
                placeholder="QT-2026-1001"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Amount (INR) *
              </label>
              <input
                type="number"
                min={0}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as QuotationRow["status"])}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="DRAFT">Draft</option>
                <option value="SENT">Sent</option>
                <option value="ACCEPTED">Accepted</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Sent Date</label>
            <input
              type="date"
              value={sentDate}
              onChange={(e) => setSentDate(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>

          {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Saving..." : "Create Quotation"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
