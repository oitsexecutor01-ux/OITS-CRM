"use client";

import { useAuthenticatedFile } from "@/components/AuthenticatedFile";

import { useEffect, useState } from "react";
import { ArrowLeftRight, Plus, Trash2, Search, Image as ImageIcon, FileText } from "lucide-react";
import { Modal } from "@/components/Modal";
import { formatINR } from "@/lib/finance-format";

type Category = { id: string; name: string; type: "INCOME" | "EXPENSE"; color: string };
type TxSource = "COMPANY" | "EVENT" | "STAFF_ALLOCATION" | "STAFF_EXPENSE";
type Transaction = {
  id: string;
  source?: TxSource;
  type: "INCOME" | "EXPENSE";
  amount: number;
  description: string;
  date: string;
  paymentMethod: string;
  notes: string;
  category: Category | null;
  event?: { id: string; name: string } | null;
  staffAllocation?: {
    staff: { id: string; name: string; email: string };
    allocatedBy: { id: string; name: string };
  } | null;
  staffExpense?: {
    staff: { id: string; name: string; email: string };
    hasBill: boolean;
    billFileName: string | null;
    billMimeType: string | null;
    billUrl: string | null;
  } | null;
};

export default function FinanceTransactionsPage() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filterType, setFilterType] = useState<"ALL" | "INCOME" | "EXPENSE">("ALL");
  const [filterSource, setFilterSource] = useState<"ALL" | TxSource>("ALL");
  const [billPreview, setBillPreview] = useState<Transaction | null>(null);
  const billFile = useAuthenticatedFile(billPreview?.staffExpense?.billUrl);
  const [search, setSearch] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);

  const [type, setType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState("Bank Transfer");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const [txRes, catRes] = await Promise.all([
          fetch("/api/finance/transactions", { cache: "no-store", signal: controller.signal }),
          fetch("/api/finance/categories", { cache: "no-store", signal: controller.signal }),
        ]);
        const txJson = await txRes.json().catch(() => ({}));
        const catJson = await catRes.json().catch(() => ({}));
        if (!txRes.ok) throw new Error(txJson.error || "Unable to load transactions.");
        if (!controller.signal.aborted) {
          setTransactions(txJson.transactions || []);
          setCategories(catJson.categories || []);
          setError("");
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load transactions.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/finance/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          amount: Number(amount),
          description,
          categoryId: categoryId || null,
          date,
          paymentMethod,
          notes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to add transaction.");
      setTransactions((prev) => [{ ...data.transaction, source: "COMPANY" }, ...prev]);
      setAmount("");
      setDescription("");
      setNotes("");
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add transaction.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(tx: Transaction) {
    try {
      const url = tx.event
        ? `/api/finance/events/${encodeURIComponent(tx.event.id)}/transactions/${encodeURIComponent(tx.id)}`
        : `/api/finance/transactions/${encodeURIComponent(tx.id)}`;
      const res = await fetch(url, { method: "DELETE" });
      if (!res.ok) throw new Error("Unable to delete transaction.");
      setTransactions((prev) => prev.filter((t) => t.id !== tx.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete transaction.");
    }
  }

  const visible = transactions.filter((t) => {
    const txSource: TxSource = t.source ?? (t.event ? "EVENT" : "COMPANY");
    const matchType = filterType === "ALL" || t.type === filterType;
    const matchSource = filterSource === "ALL" || txSource === filterSource;
    const q = search.trim().toLowerCase();
    const matchQ =
      !q ||
      t.description.toLowerCase().includes(q) ||
      (t.category?.name || "").toLowerCase().includes(q) ||
      (t.event?.name || "").toLowerCase().includes(q) ||
      (t.staffAllocation?.staff.name || "").toLowerCase().includes(q) ||
      (t.staffAllocation?.allocatedBy.name || "").toLowerCase().includes(q) ||
      (t.staffExpense?.staff.name || "").toLowerCase().includes(q) ||
      (t.notes || "").toLowerCase().includes(q) ||
      t.paymentMethod.toLowerCase().includes(q);
    return matchType && matchSource && matchQ;
  });

  const matchingCategories = categories.filter((c) => c.type === type);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <ArrowLeftRight className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Transactions</h1>
            <p className="text-xs text-slate-500">Record and review income and expense entries.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          <Plus className="h-4 w-4" />
          {showForm ? "Close" : "New Transaction"}
        </button>
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}

      {showForm && (
        <form onSubmit={handleCreate} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-semibold">Add Transaction</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Type</label>
              <select
                value={type}
                onChange={(e) => {
                  setType(e.target.value as "INCOME" | "EXPENSE");
                  setCategoryId("");
                }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="EXPENSE">Expense</option>
                <option value="INCOME">Income</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Amount (INR) *</label>
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Description *</label>
              <input
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g. Client retainer / Server hosting"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Uncategorized</option>
                {matchingCategories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Payment Method</label>
              <input
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">
              {saving ? "Saving…" : "Save Transaction"}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search transactions…"
              className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterSource}
              onChange={(e) => setFilterSource(e.target.value as "ALL" | TxSource)}
              aria-label="Filter by source"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="ALL">All Sources</option>
              <option value="COMPANY">Company</option>
              <option value="EVENT">Events</option>
              <option value="STAFF_ALLOCATION">Staff Allocations</option>
              <option value="STAFF_EXPENSE">Staff Expenses</option>
            </select>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value as "ALL" | "INCOME" | "EXPENSE")}
              aria-label="Filter by type"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              <option value="ALL">All Types</option>
              <option value="INCOME">Income</option>
              <option value="EXPENSE">Expense</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Description</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Method</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && <tr><td colSpan={6} className="px-4 py-8 text-center text-slate-500">Loading…</td></tr>}
              {!loading && visible.map((tx) => {
                const isStaffEntry = tx.source === "STAFF_ALLOCATION" || tx.source === "STAFF_EXPENSE";
                return (
                <tr key={`${tx.source ?? "TX"}-${tx.id}`} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 text-xs text-slate-500">{new Date(tx.date).toLocaleDateString("en-IN")}</td>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    <div>{tx.description}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {tx.event && (
                        <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                          Event: {tx.event.name}
                        </span>
                      )}
                      {tx.staffAllocation && (
                        <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                          Staff Allocation · {tx.staffAllocation.staff.name} (by {tx.staffAllocation.allocatedBy.name})
                        </span>
                      )}
                      {tx.staffExpense && (
                        <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                          Staff Expense · {tx.staffExpense.staff.name}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{tx.category?.name || "Uncategorized"}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{tx.paymentMethod}</td>
                  <td className={`px-4 py-3 text-right font-semibold ${tx.type === "INCOME" ? "text-emerald-600" : "text-rose-600"}`}>
                    {tx.type === "INCOME" ? "+" : "-"}
                    {formatINR(tx.amount)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {tx.staffExpense?.hasBill && tx.staffExpense.billUrl ? (
                      <button
                        type="button"
                        onClick={() => setBillPreview(tx)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
                      >
                        {tx.staffExpense.billMimeType?.startsWith("image/") ? (
                          <ImageIcon className="h-3.5 w-3.5" />
                        ) : (
                          <FileText className="h-3.5 w-3.5" />
                        )}
                        Bill
                      </button>
                    ) : isStaffEntry ? (
                      <span className="text-[11px] font-medium text-slate-400">Audit</span>
                    ) : (
                      <button type="button" onClick={() => void handleDelete(tx)} aria-label="Delete transaction" className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
                );
              })}
              {!loading && !visible.length && (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-500">No transactions found.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <Modal
        open={Boolean(billPreview?.staffExpense?.billUrl)}
        onClose={() => setBillPreview(null)}
        title={billPreview ? `Bill · ${billPreview.category?.name || "Expense"}` : "Bill"}
        subtitle={
          billPreview?.staffExpense
            ? `${billPreview.staffExpense.staff.name} · ${formatINR(billPreview.amount)} · ${new Date(billPreview.date).toLocaleDateString("en-IN")}`
            : ""
        }
        maxWidth="lg"
      >
        {billPreview?.staffExpense?.billUrl && !billFile.url && <p role="status">{billFile.error || "Loading bill…"}</p>}
        {billPreview?.staffExpense?.billUrl && billFile.url && (
          <div className="space-y-3">
            {billPreview.staffExpense.billMimeType?.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={billFile.url}
                alt={billPreview.staffExpense.billFileName || "Expense bill"}
                className="max-h-[70vh] w-full rounded-xl border border-slate-200 bg-slate-50 object-contain"
              />
            ) : (
              <iframe
                src={billFile.url}
                title={billPreview.staffExpense.billFileName || "Expense bill PDF"}
                className="h-[65vh] w-full rounded-xl border border-slate-200"
              />
            )}
            <div className="flex justify-end">
              <a
                href={billFile.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                Open in new tab
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
