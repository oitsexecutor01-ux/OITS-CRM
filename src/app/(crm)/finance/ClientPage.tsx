"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Wallet, TrendingUp, TrendingDown, Target, Repeat, ArrowRight, Plus, Users } from "lucide-react";
import { Modal } from "@/components/Modal";
import { formatINR } from "@/lib/finance-format";
import { StaffFinanceSection } from "@/components/finance/StaffFinanceSection";

type CategoryOption = { id: string; name: string; type: "INCOME" | "EXPENSE"; color: string };

type SummaryData = {
  roleScope: "ADMIN" | "MANAGER" | "STAFF";
  summary?: {
    totalIncome: number;
    totalExpense: number;
    netBalance: number;
    transactionCount: number;
    activeGoalsCount: number;
    activeSubscriptionsCount: number;
    monthlySubscriptionCost: number;
  };
  staffFinanceSummary?: {
    activeStaffCount: number;
    totalAllocated: number;
    totalSpent: number;
    totalBalance: number;
  };
  recentTransactions?: {
    id: string;
    source?: "COMPANY" | "EVENT" | "STAFF_ALLOCATION" | "STAFF_EXPENSE";
    type: "INCOME" | "EXPENSE";
    amount: number;
    description: string;
    date: string;
    paymentMethod: string;
    category: { id: string; name: string; color: string } | null;
    event?: { id: string; name: string } | null;
    staffLabel?: string | null;
  }[];
  goals?: { id: string; title: string; targetAmount: number; currentAmount: number; status: "ACTIVE" | "COMPLETED" }[];
  categoryBreakdown?: { id: string; name: string; type: "INCOME" | "EXPENSE"; color: string; total: number; budgetLimit: number | null }[];
};

export default function FinanceDashboardPage() {
  const [data, setData] = useState<SummaryData | null>(null);
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState<"company" | "staff">("company");
  const [modalOpen, setModalOpen] = useState(false);
  const [txType, setTxType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState("Bank Transfer");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const loadSummary = useCallback(async (signal?: AbortSignal) => {
    const sumRes = await fetch("/api/finance/summary", { cache: "no-store", signal });
    const sumJson = (await sumRes.json().catch(() => ({}))) as SummaryData & { error?: string };
    if (!sumRes.ok) throw new Error(sumJson.error || "Unable to load finance summary.");

    if (sumJson.roleScope === "ADMIN") {
      const catRes = await fetch("/api/finance/categories", { cache: "no-store", signal });
      const catJson = await catRes.json().catch(() => ({}));
      if (!signal?.aborted) {
        setCategories(catJson.categories || []);
      }
    }

    if (!signal?.aborted) {
      setData(sumJson);
      setActiveTab((prev) => (sumJson.roleScope === "ADMIN" ? prev : "staff"));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        await loadSummary(controller.signal);
        if (!controller.signal.aborted) {
          setActiveTab((prev) => {
            // Keep user selection on refresh; default admins to Company tab on first load.
            return prev;
          });
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load finance summary.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [loadSummary]);

  function openTransactionModal(initialType: "INCOME" | "EXPENSE") {
    setTxType(initialType);
    setAmount("");
    setDescription("");
    setCategoryId("");
    setDate(new Date().toISOString().slice(0, 10));
    setPaymentMethod("Bank Transfer");
    setNotes("");
    setFormError("");
    setModalOpen(true);
  }

  async function handleCreateTransaction(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const res = await fetch("/api/finance/transactions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: txType,
          amount: Number(amount),
          description,
          categoryId: categoryId || null,
          date,
          paymentMethod,
          notes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to add transaction.");
      await loadSummary();
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Unable to add transaction.");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="p-6 text-sm text-slate-500">Loading Finance Dashboard…</div>;

  if (!data) {
    return (
      <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {error || "Unable to load Finance Dashboard."}
      </div>
    );
  }

  // Non-admins (STAFF and MANAGER) must never see company-wide finance data.
  if (data.roleScope !== "ADMIN") {
    return (
      <div className="space-y-6">
        {error && (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {error}
          </div>
        )}
        <StaffFinanceSection />
      </div>
    );
  }

  const s = data.summary;
  const staffSummary = data.staffFinanceSummary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900">Finance Dashboard</h1>
            <p className="text-xs text-slate-500">
              Track company income, expenses, budgets, goals, subscriptions, and staff allocations.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab("company")}
              className={`rounded-lg px-3 py-1.5 transition ${
                activeTab === "company" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Company Finance
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("staff")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                activeTab === "staff" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Staff Allocations &amp; Expenses
            </button>
          </div>
          {activeTab === "company" && (
            <button
              type="button"
              onClick={() => openTransactionModal("EXPENSE")}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Add Transaction
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {activeTab === "staff" ? (
        <StaffFinanceSection />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Net Balance</span>
                <Wallet className="h-4 w-4 shrink-0 text-indigo-600" />
              </div>
              <p className="mt-2 truncate text-lg font-bold text-slate-900 sm:text-2xl">{formatINR(s?.netBalance ?? 0)}</p>
              <p className="mt-1 text-[11px] text-slate-500 sm:text-xs">{s?.transactionCount ?? 0} total transactions</p>
            </div>
            <button
              type="button"
              onClick={() => openTransactionModal("INCOME")}
              className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-emerald-300 hover:shadow-xs sm:p-5"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Total Income</span>
                <TrendingUp className="h-4 w-4 shrink-0 text-emerald-600" />
              </div>
              <p className="mt-2 truncate text-lg font-bold text-emerald-700 sm:text-2xl">{formatINR(s?.totalIncome ?? 0)}</p>
              <p className="mt-1 text-[11px] text-slate-500 sm:text-xs">Click to add income</p>
            </button>
            <button
              type="button"
              onClick={() => openTransactionModal("EXPENSE")}
              className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-rose-300 hover:shadow-xs sm:p-5"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Total Expenses</span>
                <TrendingDown className="h-4 w-4 shrink-0 text-rose-600" />
              </div>
              <p className="mt-2 truncate text-lg font-bold text-rose-600 sm:text-2xl">{formatINR(s?.totalExpense ?? 0)}</p>
              <p className="mt-1 text-[11px] text-slate-500 sm:text-xs">Click to add expense</p>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("staff")}
              className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-indigo-300 hover:shadow-xs sm:p-5"
            >
              <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                <span>Staff Balances</span>
                <Users className="h-4 w-4 shrink-0 text-indigo-600" />
              </div>
              <p className="mt-2 truncate text-lg font-bold text-slate-900 sm:text-2xl">
                {formatINR(staffSummary?.totalBalance ?? 0)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 sm:text-xs">
                {staffSummary?.activeStaffCount ?? 0} active staff · Spent {formatINR(staffSummary?.totalSpent ?? 0)}
              </p>
            </button>
          </div>

          <div className="grid gap-6 lg:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">Recent Transactions</h2>
                <Link href="/finance/transactions" className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline">
                  View all <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              <div className="divide-y divide-slate-100">
                {(data.recentTransactions ?? []).map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{tx.description}</p>
                      <p className="text-xs text-slate-500">
                        {tx.event ? `Event: ${tx.event.name} · ` : ""}
                        {tx.source === "STAFF_ALLOCATION" ? "Staff Allocation · " : ""}
                        {tx.source === "STAFF_EXPENSE" ? "Staff Expense · " : ""}
                        {tx.category?.name || "Uncategorized"} · {tx.paymentMethod} · {new Date(tx.date).toLocaleDateString("en-IN")}
                      </p>
                    </div>
                    <span className={`shrink-0 font-semibold ${tx.type === "INCOME" ? "text-emerald-600" : "text-rose-600"}`}>
                      {tx.type === "INCOME" ? "+" : "-"}
                      {formatINR(tx.amount)}
                    </span>
                  </div>
                ))}
                {!(data.recentTransactions?.length) && (
                  <p className="py-8 text-center text-sm text-slate-500">No transactions yet. Add your first transaction.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-base font-semibold text-slate-900">
                  <Target className="h-4 w-4 text-indigo-600" />
                  Savings Goals
                </h2>
                <Link href="/finance/goals" className="text-xs font-semibold text-indigo-600 hover:underline">
                  Manage
                </Link>
              </div>
              <div className="space-y-4">
                {(data.goals ?? []).slice(0, 4).map((goal) => {
                  const pct = Math.min(100, Math.round((goal.currentAmount / Math.max(1, goal.targetAmount)) * 100));
                  return (
                    <div key={goal.id} className="space-y-1.5">
                      <div className="flex justify-between text-xs font-medium">
                        <span className="truncate text-slate-800">{goal.title}</span>
                        <span className="text-slate-500">{pct}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-indigo-600" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {formatINR(goal.currentAmount)} of {formatINR(goal.targetAmount)}
                      </p>
                    </div>
                  );
                })}
                {!(data.goals?.length) && (
                  <p className="py-8 text-center text-sm text-slate-500">No goals created yet.</p>
                )}
              </div>
              <div className="mt-5 flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-slate-600">
                  <Repeat className="h-3.5 w-3.5 text-amber-600" />
                  Monthly Subscriptions
                </span>
                <span className="font-semibold text-slate-900">{formatINR(s?.monthlySubscriptionCost ?? 0)}</span>
              </div>
            </div>
          </div>
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={() => { if (!saving) setModalOpen(false); }}
        title={txType === "INCOME" ? "Add Income" : "Add Expense"}
        subtitle="Record a transaction directly from the Finance Dashboard"
        maxWidth="md"
      >
        <form onSubmit={handleCreateTransaction} className="space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => { setTxType("INCOME"); setCategoryId(""); }}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                txType === "INCOME" ? "border-emerald-600 bg-emerald-50 text-emerald-700" : "border-slate-200 text-slate-600"
              }`}
            >
              Income
            </button>
            <button
              type="button"
              onClick={() => { setTxType("EXPENSE"); setCategoryId(""); }}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                txType === "EXPENSE" ? "border-rose-600 bg-rose-50 text-rose-700" : "border-slate-200 text-slate-600"
              }`}
            >
              Expense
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
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Date *
              <input
                required
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="grid gap-1 text-xs font-medium text-slate-700">
            Description *
            <input
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={txType === "INCOME" ? "e.g. Client retainer payment" : "e.g. Office supplies"}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Category
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Uncategorized</option>
                {categories.filter((c) => c.type === txType).map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Payment Method
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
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
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional reference or note"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          {formError && <p role="alert" className="text-xs font-medium text-rose-600">{formError}</p>}
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? "Saving…" : txType === "INCOME" ? "Save Income" : "Save Expense"}
          </button>
        </form>
      </Modal>
    </div>
  );
}
