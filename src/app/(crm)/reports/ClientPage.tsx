"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";

import { useCallback, useEffect, useState } from "react";
import { BarChart3, Receipt, Plus, Trophy, FileText, Users } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { hasUserPermission, ROLE_LABELS } from "@/lib/rbac";
import { formatCurrency, formatDate } from "@/lib/utils";
import { celebrate } from "@/lib/celebrate";
import type { UserRole } from "@prisma/client";

interface ReportData {
  filterOptions?: { id: string; name: string; reportsToId: string | null }[];
  month: string;
  salesSummary: {
    totalEnquiries: number;
    wonCount: number;
    lostCount: number;
    wonValue: number;
    conversionRate: number;
    totalLeads: number;
    totalReceiptsAmount: number;
    receiptsCount: number;
  };
  teamPerformance: Array<{
    userId: string;
    name: string;
    role: UserRole;
    assignedLeads: number;
    ownedEnquiries: number;
    wonCount: number;
    wonValue: number;
    activitiesLogged: number;
  }>;
  quotationSummary: {
    totalCount: number;
    totalAmount: number;
    byStatus: Record<string, { count: number; amount: number }>;
  };
  receipts: Array<{
    id: string;
    receiptNumber: string;
    amount: string | number;
    currency: string;
    paymentMode: string;
    referenceNo?: string | null;
    receivedAt: string;
    company: { id: string; name: string };
    quotation?: { id: string; quoteRef: string } | null;
    recordedBy: { name: string };
  }>;
}

export default function ReportsPage() {
  const { user } = useAuth();
  const canRecordReceipt = user ? hasUserPermission(user, "receipts:write") : false;

  const [search, setSearch] = useState("");
  const [staff, setStaff] = useState("");
  const [branch, setBranch] = useState("");
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [receiptModal, setReceiptModal] = useState(false);
  const [companyId, setCompanyId] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState("Bank Transfer");
  const [referenceNo, setReferenceNo] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    try {
      const res = await fetch(`/api/reports?${new URLSearchParams({ month, staff, branch })}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load reports.");
      setData(json);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load reports.");
    } finally {
      setLoading(false);
    }
  }, [month, staff, branch]);
  useLiveRefresh(["enquiries", "clients", "leads", "activities", "receipts", "quotations", "follow-ups", "team"], () => loadReport());


  useEffect(() => {
    void Promise.resolve().then(() => loadReport());
  }, [loadReport]);

  useEffect(() => {
    fetch("/api/companies")
      .then((r) => (r.ok ? r.json() : { companies: [] }))
      .then((d) => {
        setCompanies(d.companies || []);
        if (d.companies?.length > 0) setCompanyId(d.companies[0].id);
      })
      .catch(() => {});
  }, []);

  const handleCreateReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/receipts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          amount: Number(amount),
          currency: "INR",
          paymentMode,
          referenceNo: referenceNo || null,
          notes: notes || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(json.error || "Failed to record receipt.");
        return;
      }
      celebrate("paid");
      setReceiptModal(false);
      setAmount("");
      setReferenceNo("");
      setNotes("");
      loadReport();
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const visibleTeam = data?.teamPerformance.filter(row => matchesSearch(search, row.name, ROLE_LABELS[row.role])) || [];
  const visibleReceipts = data?.receipts.filter(row => matchesSearch(search, row.receiptNumber, row.company.name, row.referenceNo, row.quotation?.quoteRef, row.recordedBy.name, row.paymentMode, row.amount, row.receivedAt)) || [];
  const visibleQuoteStatuses = Object.entries(data?.quotationSummary.byStatus || {}).filter(([status]) => matchesSearch(search, status));
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Management Reports & Receipts<PageHelp page="reports" /></h1>
          <p className="text-sm text-slate-500">
            Monthly sales performance, team assignments, quotation summaries, and payment receipts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700"
          />
          {data?.filterOptions && <>
            <select aria-label="Reporting branch" value={branch} onChange={e => setBranch(e.target.value)}>
              <option value="">All reporting branches</option>
              {data.filterOptions.filter(p => data.filterOptions!.some(member => member.reportsToId === p.id)).map(p => <option key={p.id} value={p.id}>{p.name}’s branch</option>)}
            </select>
            <select aria-label="Staff member" value={staff} onChange={e => setStaff(e.target.value)}>
              <option value="">All staff</option>
              {data.filterOptions.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </>}
          {canRecordReceipt && (
            <button
              type="button"
              onClick={() => setReceiptModal(true)}
              disabled={companies.length === 0}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Record Receipt
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
          <button type="button" onClick={() => void loadReport()} className="ml-3 font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      ) : !data ? null : (
        <>
          {/* Monthly Sales KPIs */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
                <span>Monthly Won Value</span>
                <Trophy className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {formatCurrency(data.salesSummary.wonValue)}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {data.salesSummary.wonCount} won / {data.salesSummary.totalEnquiries} enquiries (
                {data.salesSummary.conversionRate}%)
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
                <span>Quotations Issued</span>
                <FileText className="h-4 w-4 text-indigo-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {formatCurrency(data.quotationSummary.totalAmount)}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {data.quotationSummary.totalCount} quotations in {data.month}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
                <span>Receipts Collected</span>
                <Receipt className="h-4 w-4 text-sky-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {formatCurrency(data.salesSummary.totalReceiptsAmount)}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {data.salesSummary.receiptsCount} receipt records
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
                <span>Leads Captured</span>
                <BarChart3 className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900">
                {data.salesSummary.totalLeads}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {data.salesSummary.lostCount} lost enquiries this month
              </p>
            </div>
          </div>

          <div className="space-y-2"><SearchBox value={search} onChange={setSearch} label="Search report rows" placeholder="Staff, company, receipt, payment reference or quotation status…" /><p className="text-xs text-slate-500">Search filters the tables below; monthly summary totals stay unchanged.</p></div>
          {/* Team Assignments & Enquiry Performance */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Team Assignments & Enquiry Performance ({data.month})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Staff Member</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Assigned Leads</th>
                    <th className="px-4 py-3">Owned Enquiries</th>
                    <th className="px-4 py-3">Won Deals</th>
                    <th className="px-4 py-3">Won Value</th>
                    <th className="px-4 py-3">Activities</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleTeam.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-sm text-slate-500">No team rows match your search.</td></tr>}
                  {visibleTeam.map((row) => (
                    <tr key={row.userId}>
                      <td className="px-4 py-3 font-semibold text-slate-900">{row.name}</td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {ROLE_LABELS[row.role]}
                      </td>
                      <td className="px-4 py-3">{row.assignedLeads}</td>
                      <td className="px-4 py-3">{row.ownedEnquiries}</td>
                      <td className="px-4 py-3 font-semibold text-emerald-700">{row.wonCount}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900">
                        {formatCurrency(row.wonValue)}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{row.activitiesLogged}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Quotation Summary + Receipt Records */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
              <h2 className="text-base font-semibold text-slate-900">Quotation Summary</h2>
              {visibleQuoteStatuses.length === 0 ? (
                <p className="text-sm text-slate-500">{search ? "No quotation statuses match your search." : `No quotations in ${data.month}.`}</p>
              ) : (
                <div className="space-y-2.5">
                  {visibleQuoteStatuses.map(([st, info]) => (
                    <div
                      key={st}
                      className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs"
                    >
                      <span className="font-semibold text-slate-700">
                        {st} ({info.count})
                      </span>
                      <span className="font-bold text-slate-900">
                        {formatCurrency(info.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3 lg:col-span-2">
              <h2 className="text-base font-semibold text-slate-900">Receipt Records</h2>
              {visibleReceipts.length === 0 ? (
                <p className="text-sm text-slate-500">{search ? "No receipts match your search." : `No receipts recorded in ${data.month}.`}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2.5">Receipt #</th>
                        <th className="px-3 py-2.5">Company</th>
                        <th className="px-3 py-2.5">Amount</th>
                        <th className="px-3 py-2.5">Mode / Ref</th>
                        <th className="px-3 py-2.5">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleReceipts.map((r) => (
                        <tr key={r.id}>
                          <td className="px-3 py-2.5 font-mono font-bold text-slate-900">
                            {r.receiptNumber}
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-800">
                            {r.company.name}
                          </td>
                          <td className="px-3 py-2.5 font-bold text-emerald-700">
                            {formatCurrency(r.amount, r.currency)}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {r.paymentMode}
                            {r.referenceNo ? ` (${r.referenceNo})` : ""}
                          </td>
                          <td className="px-3 py-2.5 text-slate-500">
                            {formatDate(r.receivedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <Modal open={receiptModal} onClose={() => { if (!submitting) setReceiptModal(false); }} title="Record Payment Receipt">
        <form onSubmit={handleCreateReceipt} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Company *</label>
            <select
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              required
            >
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
                Amount (INR) *
              </label>
              <input
                type="number"
                min={1}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Payment Mode *
              </label>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="UPI">UPI</option>
                <option value="Cheque">Cheque</option>
                <option value="Card">Card</option>
                <option value="Cash">Cash</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Reference / UTR No.
            </label>
            <input
              type="text"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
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
              onClick={() => setReceiptModal(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Recording..." : "Save Receipt"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
