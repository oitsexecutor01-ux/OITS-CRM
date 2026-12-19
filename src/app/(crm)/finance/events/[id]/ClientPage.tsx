"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  Plus,
  Search,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { formatINR } from "@/lib/finance-format";
import { FINANCE_CATEGORY_ICONS, FinanceCategoryIcon } from "@/lib/finance-category-icons";

type EventCategory = {
  id: string;
  name: string;
  type: "INCOME" | "EXPENSE";
  color: string;
  icon: string;
  budgetLimit: number | null;
  spentAmount: number;
  remainingAmount: number | null;
  _count?: { transactions: number };
};

type EventTransaction = {
  id: string;
  type: "INCOME" | "EXPENSE";
  amount: number;
  description: string;
  date: string;
  paymentMethod: string;
  notes: string;
  category: { id: string; name: string; type: "INCOME" | "EXPENSE"; color: string; icon: string } | null;
};

type EventDetail = {
  id: string;
  name: string;
  description: string;
  allocatedBudget: number;
  eventDate: string | null;
  status: string;
  totalIncome: number;
  totalExpense: number;
  remainingBudget: number;
  netBalance: number;
  categories: EventCategory[];
  transactions: EventTransaction[];
};

export default function FinanceEventDetailClientPage({ eventId }: { eventId: string }) {
  const [detail, setDetail] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Create Event Category Form
  const [catName, setCatName] = useState("");
  const [catType, setCatType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [catBudget, setCatBudget] = useState("");
  const [catColor, setCatColor] = useState("#6366f1");
  const [catIcon, setCatIcon] = useState("tag");
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [catSaving, setCatSaving] = useState(false);

  // Create Event Transaction Modal
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txType, setTxType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [txAmount, setTxAmount] = useState("");
  const [txDesc, setTxDesc] = useState("");
  const [txCatId, setTxCatId] = useState("");
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txMethod, setTxMethod] = useState("Bank Transfer");
  const [txNotes, setTxNotes] = useState("");
  const [txSaving, setTxSaving] = useState(false);
  const [txFilter, setTxFilter] = useState<"ALL" | "INCOME" | "EXPENSE">("ALL");
  const [txSearch, setTxSearch] = useState("");

  const loadDetail = useCallback(async () => {
    const res = await fetch(`/api/finance/events/${encodeURIComponent(eventId)}`, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Unable to load event details.");
    setDetail(data.event);
  }, [eventId]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await loadDetail();
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Unable to load event details.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadDetail]);

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    setCatSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/finance/events/${encodeURIComponent(eventId)}/categories`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: catName,
          type: catType,
          color: catColor,
          icon: catIcon,
          budgetLimit: catBudget ? Number(catBudget) : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to create event category.");
      setCatName("");
      setCatBudget("");
      setCatIcon("tag");
      setIconPickerOpen(false);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create event category.");
    } finally {
      setCatSaving(false);
    }
  }

  async function handleDeleteCategory(categoryId: string) {
    setError("");
    try {
      const res = await fetch(
        `/api/finance/events/${encodeURIComponent(eventId)}/categories/${encodeURIComponent(categoryId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error("Unable to delete event category.");
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete event category.");
    }
  }

  function openTxModal(initialType: "INCOME" | "EXPENSE") {
    setTxType(initialType);
    setTxAmount("");
    setTxDesc("");
    setTxCatId("");
    setTxDate(new Date().toISOString().slice(0, 10));
    setTxMethod("Bank Transfer");
    setTxNotes("");
    setTxModalOpen(true);
  }

  async function handleCreateTx(e: React.FormEvent) {
    e.preventDefault();
    setTxSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/finance/events/${encodeURIComponent(eventId)}/transactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: txType,
          amount: Number(txAmount),
          description: txDesc,
          categoryId: txCatId || null,
          date: txDate,
          paymentMethod: txMethod,
          notes: txNotes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to add event transaction.");
      setTxModalOpen(false);
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add event transaction.");
    } finally {
      setTxSaving(false);
    }
  }

  async function handleDeleteTx(txId: string) {
    setError("");
    try {
      const res = await fetch(
        `/api/finance/events/${encodeURIComponent(eventId)}/transactions/${encodeURIComponent(txId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) throw new Error("Unable to delete transaction.");
      await loadDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete transaction.");
    }
  }

  const q = txSearch.trim().toLowerCase();
  const visibleTransactions = (detail?.transactions ?? []).filter((t) => {
    const matchType = txFilter === "ALL" || t.type === txFilter;
    const matchQ =
      !q ||
      t.description.toLowerCase().includes(q) ||
      (t.category?.name || "").toLowerCase().includes(q) ||
      t.paymentMethod.toLowerCase().includes(q);
    return matchType && matchQ;
  });

  if (loading) return <div className="p-6 text-sm text-slate-500">Loading event…</div>;
  if (!detail) {
    return (
      <div className="space-y-4">
        <Link href="/finance/events" className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 hover:underline">
          <ArrowLeft className="h-4 w-4" />
          Back to Events
        </Link>
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error || "Event not found."}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="space-y-1">
          <Link href="/finance/events" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Events
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">{detail.name}</h1>
            {detail.eventDate && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
                <CalendarDays className="h-3 w-3" />
                {new Date(detail.eventDate).toLocaleDateString("en-IN")}
              </span>
            )}
          </div>
          {detail.description && <p className="text-xs text-slate-500">{detail.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openTxModal("INCOME")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Income
          </button>
          <button
            type="button"
            onClick={() => openTxModal("EXPENSE")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Expense
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Allocated Budget</span>
            <Wallet className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-1.5 text-lg font-bold text-slate-900 sm:text-xl">{formatINR(detail.allocatedBudget)}</p>
        </div>
        <button
          type="button"
          onClick={() => openTxModal("INCOME")}
          className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-emerald-300"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Event Income</span>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-lg font-bold text-emerald-700 sm:text-xl">{formatINR(detail.totalIncome)}</p>
          <p className="text-[11px] text-slate-500">Click to add income</p>
        </button>
        <button
          type="button"
          onClick={() => openTxModal("EXPENSE")}
          className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 text-left transition hover:border-rose-300"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Event Expenses</span>
            <TrendingDown className="h-4 w-4 text-rose-600" />
          </div>
          <p className="mt-1.5 text-lg font-bold text-rose-600 sm:text-xl">{formatINR(detail.totalExpense)}</p>
          <p className="text-[11px] text-slate-500">Click to add expense</p>
        </button>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Remaining Budget</span>
            <Sparkles className="h-4 w-4 text-amber-600" />
          </div>
          <p className={`mt-1.5 text-lg font-bold sm:text-xl ${detail.remainingBudget < 0 ? "text-rose-600" : "text-emerald-700"}`}>
            {detail.remainingBudget < 0
              ? `Over ${formatINR(Math.abs(detail.remainingBudget))}`
              : formatINR(detail.remainingBudget)}
          </p>
          <p className="text-[11px] text-slate-500">Net w/ income: {formatINR(detail.netBalance)}</p>
        </div>
      </div>

      {/* Event Categories */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="text-base font-semibold text-slate-900">Event Categories</h2>
        <form onSubmit={handleCreateCategory} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <input
              required
              value={catName}
              onChange={(e) => setCatName(e.target.value)}
              placeholder="Category name *"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
            <select
              value={catType}
              onChange={(e) => setCatType(e.target.value as "INCOME" | "EXPENSE")}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="EXPENSE">Expense</option>
              <option value="INCOME">Income</option>
            </select>
            <input
              type="number"
              min="1"
              step="0.01"
              value={catBudget}
              onChange={(e) => setCatBudget(e.target.value)}
              placeholder="Budget limit (opt)"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            />
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-600">Color</label>
              <input
                type="color"
                value={catColor}
                onChange={(e) => setCatColor(e.target.value)}
                className="h-9 w-12 cursor-pointer rounded border border-slate-200"
              />
            </div>
            <button
              type="button"
              onClick={() => setIconPickerOpen((prev) => !prev)}
              className="inline-flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
            >
              <span className="inline-flex items-center gap-2">
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-lg"
                  style={{ backgroundColor: `${catColor}1f`, color: catColor }}
                >
                  <FinanceCategoryIcon name={catIcon} className="h-3.5 w-3.5" />
                </span>
                <span className="truncate">{FINANCE_CATEGORY_ICONS.find((i) => i.key === catIcon)?.label ?? "Icon"}</span>
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
            <button
              type="submit"
              disabled={catSaving}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              {catSaving ? "Adding…" : "Add Category"}
            </button>
          </div>
          {iconPickerOpen && (
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-6 lg:grid-cols-8">
              {FINANCE_CATEGORY_ICONS.map(({ key, label, Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setCatIcon(key);
                    setIconPickerOpen(false);
                  }}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-[11px] transition ${
                    catIcon === key
                      ? "border-indigo-500 bg-indigo-50 font-semibold text-indigo-700"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="w-full truncate text-center">{label}</span>
                </button>
              ))}
            </div>
          )}
        </form>

        {detail.categories.length === 0 ? (
          <p className="text-xs text-slate-500">No categories yet for this event. Add categories like Venue, Food, Stage, Tickets, etc.</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {detail.categories.map((cat) => (
              <div key={cat.id} className="space-y-2 rounded-xl border border-slate-200 p-3.5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                      style={{ backgroundColor: `${cat.color}1f`, color: cat.color }}
                    >
                      <FinanceCategoryIcon name={cat.icon} className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{cat.name}</p>
                      <p className="text-xs text-slate-500">
                        {cat.type === "INCOME" ? "Income" : "Expense"} · {cat._count?.transactions ?? 0} txns
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCategory(cat.id)}
                    aria-label={`Delete ${cat.name}`}
                    className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="flex justify-between border-t border-slate-100 pt-2 text-xs">
                  <span className="text-slate-500">{cat.type === "INCOME" ? "Received" : "Spent"}</span>
                  <span className="font-semibold text-slate-900">{formatINR(cat.spentAmount)}</span>
                </div>
                {cat.budgetLimit !== null && (
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500">Limit: {formatINR(cat.budgetLimit)}</span>
                    <span className={(cat.remainingAmount ?? 0) < 0 ? "font-semibold text-rose-600" : "font-semibold text-emerald-600"}>
                      {(cat.remainingAmount ?? 0) < 0
                        ? `Over ${formatINR(Math.abs(cat.remainingAmount ?? 0))}`
                        : `${formatINR(cat.remainingAmount ?? 0)} left`}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Event Transaction History */}
      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-900">Event Transaction History</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                placeholder="Search history…"
                className="rounded-xl border border-slate-200 py-1.5 pl-8 pr-3 text-xs"
              />
            </div>
            {(["ALL", "EXPENSE", "INCOME"] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setTxFilter(tab)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  txFilter === tab ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {tab === "ALL" ? "All" : tab === "EXPENSE" ? "Expenses" : "Income"}
              </button>
            ))}
          </div>
        </div>

        {visibleTransactions.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
            No event transactions yet. Click Add Expense or Add Income above.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-sm">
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
                {visibleTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs text-slate-500">{new Date(tx.date).toLocaleDateString("en-IN")}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <div>{tx.description}</div>
                      {tx.notes && <p className="text-xs font-normal text-slate-500">{tx.notes}</p>}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="flex h-6 w-6 items-center justify-center rounded-md"
                          style={{
                            backgroundColor: `${tx.category?.color || "#6366f1"}1f`,
                            color: tx.category?.color || "#6366f1",
                          }}
                        >
                          <FinanceCategoryIcon name={tx.category?.icon} className="h-3.5 w-3.5" />
                        </span>
                        {tx.category?.name || "Uncategorized"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{tx.paymentMethod}</td>
                    <td className={`px-4 py-3 text-right font-semibold ${tx.type === "INCOME" ? "text-emerald-600" : "text-rose-600"}`}>
                      {tx.type === "INCOME" ? "+" : "-"}
                      {formatINR(tx.amount)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDeleteTx(tx.id)}
                        aria-label={`Delete ${tx.description}`}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Event Transaction Modal */}
      <Modal
        open={txModalOpen}
        onClose={() => { if (!txSaving) setTxModalOpen(false); }}
        title={txType === "INCOME" ? "Add Event Income" : "Add Event Expense"}
        subtitle={`Event: ${detail.name}`}
        maxWidth="md"
      >
        <form onSubmit={handleCreateTx} className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => { setTxType("EXPENSE"); setTxCatId(""); }}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                txType === "EXPENSE" ? "border-rose-600 bg-rose-50 text-rose-700" : "border-slate-200 text-slate-600"
              }`}
            >
              Expense
            </button>
            <button
              type="button"
              onClick={() => { setTxType("INCOME"); setTxCatId(""); }}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                txType === "INCOME" ? "border-emerald-600 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600"
              }`}
            >
              Income
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Amount (₹) *
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={txAmount}
                onChange={(e) => setTxAmount(e.target.value)}
                placeholder="0.00"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Date *
              <input
                required
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="grid gap-1 text-xs font-medium text-slate-700">
            Description *
            <input
              required
              value={txDesc}
              onChange={(e) => setTxDesc(e.target.value)}
              placeholder={txType === "EXPENSE" ? "e.g. Stage & lighting" : "e.g. Ticket sales / sponsorship"}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Event Category
              <select
                value={txCatId}
                onChange={(e) => setTxCatId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Uncategorized</option>
                {detail.categories
                  .filter((c) => c.type === txType)
                  .map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Payment Method
              <select
                value={txMethod}
                onChange={(e) => setTxMethod(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="Bank Transfer">Bank Transfer</option>
                <option value="UPI">UPI</option>
                <option value="Card">Card</option>
                <option value="Cash">Cash</option>
                <option value="Other">Other</option>
              </select>
            </label>
          </div>
          <label className="grid gap-1 text-xs font-medium text-slate-700">
            Notes (optional)
            <input
              value={txNotes}
              onChange={(e) => setTxNotes(e.target.value)}
              placeholder="Optional note"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={txSaving}
            className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {txSaving ? "Saving…" : txType === "INCOME" ? "Save Event Income" : "Save Event Expense"}
          </button>
        </form>
      </Modal>
    </div>
  );
}
