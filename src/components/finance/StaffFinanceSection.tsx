"use client";

import { useAuthenticatedFile } from "@/components/AuthenticatedFile";

import { useCallback, useEffect, useState } from "react";
import {
  Wallet,
  Send,
  ReceiptText,
  Users,
  TrendingDown,
  TrendingUp,
  Image as ImageIcon,
  FileText,
  Filter,
  Upload,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { formatINR } from "@/lib/finance-format";
import {
  SearchableStaffSelect,
  type EligibleStaffOption,
} from "@/components/finance/SearchableStaffSelect";

type WalletSummary = {
  balance: number;
  totalAllocated: number;
  totalSpent: number;
};

type StaffAllocationItem = {
  id: string;
  staffId: string;
  staff: { id: string; name: string; email: string; roleTitle: string | null };
  allocatedById: string;
  allocatedBy: { id: string; name: string; email: string; roleTitle: string | null };
  amount: number;
  purpose: string;
  allocationDate: string;
  previousBalance: number;
  newBalance: number;
  createdAt: string;
};

type StaffExpenseItem = {
  id: string;
  staffId: string;
  staff: { id: string; name: string; email: string; roleTitle: string | null };
  category: string;
  amount: number;
  expenseDate: string;
  note: string;
  hasBill: boolean;
  billFileName: string | null;
  billMimeType: string | null;
  billUrl: string | null;
  previousBalance: number;
  newBalance: number;
  createdAt: string;
};

type OverviewResponse = {
  roleScope: "ADMIN" | "MANAGER" | "STAFF";
  currentUserId: string;
  myWallet: WalletSummary;
  teamSummary: {
    activeStaffCount: number;
    totalAllocated: number;
    totalSpent: number;
    totalBalance: number;
  } | null;
  managedStaff: EligibleStaffOption[];
  categories: string[];
  allocations: StaffAllocationItem[];
  expenses: StaffExpenseItem[];
};

const todayISO = () => new Date().toISOString().slice(0, 10);

export function StaffFinanceSection() {
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Filters
  const [filterStaffId, setFilterStaffId] = useState("");
  const [filterCategory, setFilterCategory] = useState("");

  // Allocate modal
  const [allocateOpen, setAllocateOpen] = useState(false);
  const [allocStaffId, setAllocStaffId] = useState("");
  const [allocAmount, setAllocAmount] = useState("");
  const [allocPurpose, setAllocPurpose] = useState("");
  const [allocDate, setAllocDate] = useState(todayISO);
  const [allocSaving, setAllocSaving] = useState(false);
  const [allocError, setAllocError] = useState("");

  // Expense modal
  const [expenseOpen, setExpenseOpen] = useState(false);
  const [expCategory, setExpCategory] = useState("Petrol");
  const [expCustomCategory, setExpCustomCategory] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expDate, setExpDate] = useState(todayISO);
  const [expNote, setExpNote] = useState("");
  const [expBillFile, setExpBillFile] = useState<File | null>(null);
  const [expSaving, setExpSaving] = useState(false);
  const [expError, setExpError] = useState("");

  // Bill viewer modal
  const [billPreview, setBillPreview] = useState<StaffExpenseItem | null>(null);
  const billFile = useAuthenticatedFile(billPreview?.billUrl);

  const loadOverview = useCallback(
    async (staffFilter = filterStaffId, categoryFilter = filterCategory, signal?: AbortSignal) => {
      const qs = new URLSearchParams();
      if (staffFilter) qs.set("staffId", staffFilter);
      if (categoryFilter) qs.set("category", categoryFilter);
      const url = `/api/finance/staff/overview${qs.toString() ? `?${qs.toString()}` : ""}`;
      const res = await fetch(url, { cache: "no-store", signal });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load staff finance data.");
      if (!signal?.aborted) {
        setData(json as OverviewResponse);
        setError("");
      }
    },
    [filterStaffId, filterCategory],
  );

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        await loadOverview(filterStaffId, filterCategory, controller.signal);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Unable to load staff finance data.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [loadOverview, filterStaffId, filterCategory]);

  function openAllocateModal(preselectedStaffId = "") {
    setAllocStaffId(preselectedStaffId);
    setAllocAmount("");
    setAllocPurpose("");
    setAllocDate(todayISO());
    setAllocError("");
    setAllocateOpen(true);
  }

  function openExpenseModal() {
    setExpCategory("Petrol");
    setExpCustomCategory("");
    setExpAmount("");
    setExpDate(todayISO());
    setExpNote("");
    setExpBillFile(null);
    setExpError("");
    setExpenseOpen(true);
  }

  async function handleAllocateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!allocStaffId) {
      setAllocError("Please select an active staff member.");
      return;
    }
    setAllocSaving(true);
    setAllocError("");
    setSuccessMsg("");
    try {
      const res = await fetch("/api/finance/staff/allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          staffId: allocStaffId,
          amount: Number(allocAmount),
          purpose: allocPurpose,
          date: allocDate,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to allocate funds.");
      await loadOverview(filterStaffId, filterCategory);
      setAllocateOpen(false);
      setSuccessMsg(
        `Allocated ${formatINR(json.allocation.amount)} to ${json.allocation.staff.name}. New balance: ${formatINR(json.wallet.balance)}.`,
      );
    } catch (err) {
      setAllocError(err instanceof Error ? err.message : "Unable to allocate funds.");
    } finally {
      setAllocSaving(false);
    }
  }

  async function handleExpenseSubmit(e: React.FormEvent) {
    e.preventDefault();
    const finalCategory =
      expCategory === "Custom" ? expCustomCategory.trim() : expCategory;
    if (!finalCategory) {
      setExpError("Please enter a category name.");
      return;
    }
    if (expBillFile && expBillFile.size > 2 * 1024 * 1024) {
      setExpError("Bill photo must be 2 MB or smaller.");
      return;
    }

    setExpSaving(true);
    setExpError("");
    setSuccessMsg("");
    try {
      const formData = new FormData();
      formData.append("category", finalCategory);
      formData.append("amount", expAmount);
      formData.append("date", expDate);
      formData.append("note", expNote);
      if (expBillFile) {
        formData.append("bill", expBillFile);
      }
      const res = await fetch("/api/finance/staff/expenses", {
        method: "POST",
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to record expense.");
      await loadOverview(filterStaffId, filterCategory);
      setExpenseOpen(false);
      setSuccessMsg(
        `Recorded ${finalCategory} expense of ${formatINR(json.expense.amount)}. Updated balance: ${formatINR(json.wallet.balance)}.`,
      );
    } catch (err) {
      setExpError(err instanceof Error ? err.message : "Unable to record expense.");
    } finally {
      setExpSaving(false);
    }
  }

  if (loading && !data) {
    return <div className="p-6 text-sm text-slate-500">Loading Staff Finance…</div>;
  }

  const isStaff = data?.roleScope === "STAFF";
  const canAllocate = data?.roleScope === "ADMIN" || data?.roleScope === "MANAGER";
  const categories = data?.categories ?? [
    "Petrol",
    "Tea",
    "Food",
    "Travel",
    "Office Supplies",
    "Accommodation",
    "Phone & Internet",
    "Other",
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {isStaff ? "My Finance Wallet & Expenses" : "Staff Allocation & Expense Tracking"}
            </h2>
            <p className="text-xs text-slate-500">
              {isStaff
                ? "Track your allocated balance and record field expenses with optional bills."
                : data?.roleScope === "ADMIN"
                  ? "Allocate funds to any active staff member and review all allocations, expenses, and bills."
                  : "Allocate funds to your team and review their allocations, expenses, bills, and balances."}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openExpenseModal}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <ReceiptText className="h-4 w-4 text-rose-600" />
            Record Expense
          </button>
          {canAllocate && (
            <button
              type="button"
              onClick={() => openAllocateModal()}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              <Send className="h-4 w-4" />
              Allocate Funds
            </button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {successMsg && (
        <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      {/* Summary Cards */}
      {isStaff ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>My Current Balance</span>
              <Wallet className="h-4 w-4 text-indigo-600" />
            </div>
            <p
              className={`mt-2 text-2xl font-bold ${
                (data?.myWallet.balance ?? 0) < 0 ? "text-rose-600" : "text-slate-900"
              }`}
            >
              {formatINR(data?.myWallet.balance ?? 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Available in your wallet</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Allocated to Me</span>
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-emerald-700">
              {formatINR(data?.myWallet.totalAllocated ?? 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">{data?.allocations.length ?? 0} allocation records</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Spent</span>
              <TrendingDown className="h-4 w-4 text-rose-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-rose-600">
              {formatINR(data?.myWallet.totalSpent ?? 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">{data?.expenses.length ?? 0} expense entries</p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Active Staff</span>
              <Users className="h-4 w-4 text-indigo-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900">
              {data?.teamSummary?.activeStaffCount ?? 0}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {data?.roleScope === "ADMIN" ? "All active staff" : "Under your responsibility"}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Allocated</span>
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            </div>
            <p className="mt-2 truncate text-xl font-bold text-emerald-700 sm:text-2xl">
              {formatINR(data?.teamSummary?.totalAllocated ?? 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Disbursed to staff</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Total Spent</span>
              <TrendingDown className="h-4 w-4 text-rose-600" />
            </div>
            <p className="mt-2 truncate text-xl font-bold text-rose-600 sm:text-2xl">
              {formatINR(data?.teamSummary?.totalSpent ?? 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Logged staff expenses</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              <span>Staff Balance Total</span>
              <Wallet className="h-4 w-4 text-indigo-600" />
            </div>
            <p
              className={`mt-2 truncate text-xl font-bold sm:text-2xl ${
                (data?.teamSummary?.totalBalance ?? 0) < 0 ? "text-rose-600" : "text-slate-900"
              }`}
            >
              {formatINR(data?.teamSummary?.totalBalance ?? 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">My bal: {formatINR(data?.myWallet.balance ?? 0)}</p>
          </div>
        </div>
      )}

      {/* Personal Wallet Strip for Managers/Admins who also received allocations or spent funds */}
      {canAllocate &&
        (data?.myWallet.totalAllocated > 0 || data?.myWallet.totalSpent > 0) && (
          <div className="grid grid-cols-3 gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 text-xs sm:text-sm">
            <div>
              <p className="font-medium text-slate-500">My Personal Balance</p>
              <p className={`mt-0.5 text-lg font-bold ${data.myWallet.balance < 0 ? "text-rose-600" : "text-slate-900"}`}>
                {formatINR(data.myWallet.balance)}
              </p>
            </div>
            <div>
              <p className="font-medium text-slate-500">Allocated to Me</p>
              <p className="mt-0.5 text-lg font-bold text-emerald-700">
                {formatINR(data.myWallet.totalAllocated)}
              </p>
            </div>
            <div>
              <p className="font-medium text-slate-500">My Expenses</p>
              <p className="mt-0.5 text-lg font-bold text-rose-600">
                {formatINR(data.myWallet.totalSpent)}
              </p>
            </div>
          </div>
        )}

      {/* Staff Balances Table (Manager / Admin only) */}
      {canAllocate && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
            <h3 className="text-sm font-semibold text-slate-900">Staff Balances</h3>
            {filterStaffId && (
              <button
                type="button"
                onClick={() => setFilterStaffId("")}
                className="text-xs font-semibold text-indigo-600 hover:underline"
              >
                Show all staff
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Staff Member</th>
                  <th className="px-4 py-3 font-medium text-right">Total Allocated</th>
                  <th className="px-4 py-3 font-medium text-right">Total Spent</th>
                  <th className="px-4 py-3 font-medium text-right">Current Balance</th>
                  <th className="px-4 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.managedStaff ?? []).map((member) => {
                  const selected = filterStaffId === member.id;
                  return (
                    <tr
                      key={member.id}
                      className={`hover:bg-slate-50 ${selected ? "bg-indigo-50/50" : ""}`}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setFilterStaffId(selected ? "" : member.id)}
                          className="text-left"
                        >
                          <p className="font-medium text-slate-900 hover:text-indigo-600">{member.name}</p>
                          <p className="text-xs text-slate-500">
                            {member.email}
                            {member.roleTitle ? ` · ${member.roleTitle}` : ""}
                          </p>
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-emerald-700">
                        {formatINR(member.wallet.totalAllocated)}
                      </td>
                      <td className="px-4 py-3 text-right font-medium text-rose-600">
                        {formatINR(member.wallet.totalSpent)}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-bold ${
                          member.wallet.balance < 0 ? "text-rose-600" : "text-slate-900"
                        }`}
                      >
                        {formatINR(member.wallet.balance)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openAllocateModal(member.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Send className="h-3 w-3" />
                          Allocate
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {!(data?.managedStaff.length) && (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                      No active staff found under your responsibility.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Filters bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
          <Filter className="h-3.5 w-3.5" />
          Filter:
        </div>
        {canAllocate && (
          <select
            value={filterStaffId}
            onChange={(e) => setFilterStaffId(e.target.value)}
            aria-label="Filter by staff"
            className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="">All accessible staff</option>
            <option value={data?.currentUserId || ""}>My own records</option>
            {(data?.managedStaff ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        )}
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          aria-label="Filter expenses by category"
          className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700"
        >
          <option value="">All expense categories</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* Allocations Audit Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">
            {isStaff ? "My Allocations" : "Allocation Audit History"}
          </h3>
          <p className="text-xs text-slate-500">
            Every allocation is immediately disbursed and recorded with recipient, amount, date, and issuer.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Staff</th>
                <th className="px-4 py-3 font-medium">Purpose</th>
                <th className="px-4 py-3 font-medium">Allocated By</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium text-right">Balance After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.allocations ?? []).map((a) => (
                <tr key={a.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{new Date(a.allocationDate).toLocaleDateString("en-IN")}</div>
                    <div className="text-[11px] text-slate-400">
                      {new Date(a.createdAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{a.staff.name}</p>
                    <p className="text-xs text-slate-500">{a.staff.email}</p>
                  </td>
                  <td className="px-4 py-3 text-slate-700">{a.purpose}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{a.allocatedBy.name}</td>
                  <td className="px-4 py-3 text-right font-semibold text-emerald-600">
                    +{formatINR(a.amount)}
                  </td>
                  <td className="px-4 py-3 text-right text-xs font-medium text-slate-700">
                    {formatINR(a.newBalance)}
                  </td>
                </tr>
              ))}
              {!(data?.allocations.length) && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-sm text-slate-500">
                    No allocations recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Expenses Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-5 py-4">
          <h3 className="text-sm font-semibold text-slate-900">
            {isStaff ? "My Expenses" : "Staff Expense Transactions"}
          </h3>
          <p className="text-xs text-slate-500">
            Categorized expenses with balance impact and attached bill photos.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Staff</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Note</th>
                <th className="px-4 py-3 font-medium">Bill</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium text-right">Balance After</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.expenses ?? []).map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {new Date(exp.expenseDate).toLocaleDateString("en-IN")}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">{exp.staff.name}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                      {exp.category}
                    </span>
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3 text-xs text-slate-600">
                    {exp.note || "—"}
                  </td>
                  <td className="px-4 py-3">
                    {exp.hasBill && exp.billUrl ? (
                      <button
                        type="button"
                        onClick={() => setBillPreview(exp)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50"
                      >
                        {exp.billMimeType?.startsWith("image/") ? (
                          <ImageIcon className="h-3.5 w-3.5" />
                        ) : (
                          <FileText className="h-3.5 w-3.5" />
                        )}
                        View Bill
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-rose-600">
                    -{formatINR(exp.amount)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right text-xs font-medium ${
                      exp.newBalance < 0 ? "text-rose-600" : "text-slate-700"
                    }`}
                  >
                    {formatINR(exp.newBalance)}
                  </td>
                </tr>
              ))}
              {!(data?.expenses.length) && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                    No expenses recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Allocate Funds Modal */}
      {canAllocate && (
        <Modal
          open={allocateOpen}
          onClose={() => {
            if (!allocSaving) setAllocateOpen(false);
          }}
          title="Allocate Funds to Staff"
          subtitle="Funds are immediately disbursed and added to the staff member's balance."
          maxWidth="md"
        >
          <form onSubmit={handleAllocateSubmit} className="space-y-4 text-sm">
            <div className="grid gap-1 text-xs font-medium text-slate-700">
              <span>Select Active Staff *</span>
              <SearchableStaffSelect
                staff={data?.managedStaff ?? []}
                value={allocStaffId}
                onChange={setAllocStaffId}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-medium text-slate-700">
                Amount (₹) *
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={allocAmount}
                  onChange={(e) => setAllocAmount(e.target.value)}
                  placeholder="0.00"
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-slate-700">
                Date *
                <input
                  required
                  type="date"
                  value={allocDate}
                  onChange={(e) => setAllocDate(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </label>
            </div>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Purpose *
              <input
                required
                value={allocPurpose}
                onChange={(e) => setAllocPurpose(e.target.value)}
                placeholder="e.g. Field visit petrol & food advance"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
            {allocError && (
              <p role="alert" className="text-xs font-medium text-rose-600">
                {allocError}
              </p>
            )}
            <button
              type="submit"
              disabled={allocSaving}
              className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {allocSaving ? "Allocating…" : "Allocate"}
            </button>
          </form>
        </Modal>
      )}

      {/* Record Expense Modal */}
      <Modal
        open={expenseOpen}
        onClose={() => {
          if (!expSaving) setExpenseOpen(false);
        }}
        title="Record Expense"
        subtitle="Deducts immediately from your finance balance."
        maxWidth="md"
      >
        <form onSubmit={handleExpenseSubmit} className="space-y-4 text-sm">
          <div className="grid gap-1.5 text-xs font-medium text-slate-700">
            <span>Category *</span>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setExpCategory(cat)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    expCategory === cat
                      ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {cat}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setExpCategory("Custom")}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  expCategory === "Custom"
                    ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                    : "border-slate-200 text-slate-600 hover:bg-slate-50"
                }`}
              >
                + Custom
              </button>
            </div>
            {expCategory === "Custom" && (
              <input
                required
                value={expCustomCategory}
                onChange={(e) => setExpCustomCategory(e.target.value)}
                placeholder="Enter custom category name"
                className="mt-1 rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Amount (₹) *
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                placeholder="0.00"
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs font-medium text-slate-700">
              Date *
              <input
                required
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </label>
          </div>
          <label className="grid gap-1 text-xs font-medium text-slate-700">
            Note (optional)
            <textarea
              rows={2}
              value={expNote}
              onChange={(e) => setExpNote(e.target.value)}
              placeholder="e.g. Client site visit petrol / team tea"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-medium text-slate-700">
            <span>Bill Photo / Receipt (optional, max 2 MB)</span>
            <span className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5 text-xs text-slate-600 hover:border-indigo-400">
              <Upload className="h-4 w-4 shrink-0 text-indigo-600" />
              <span className="truncate">
                {expBillFile ? expBillFile.name : "Choose JPG, PNG, WebP, GIF, or PDF"}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,application/pdf"
                onChange={(e) => setExpBillFile(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
            </span>
          </label>
          {expError && (
            <p role="alert" className="text-xs font-medium text-rose-600">
              {expError}
            </p>
          )}
          <button
            type="submit"
            disabled={expSaving}
            className="w-full rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {expSaving ? "Saving…" : "Save Expense"}
          </button>
        </form>
      </Modal>

      {/* Bill Preview Modal */}
      <Modal
        open={Boolean(billPreview)}
        onClose={() => setBillPreview(null)}
        title={billPreview ? `Bill · ${billPreview.category}` : "Bill"}
        subtitle={
          billPreview
            ? `${billPreview.staff.name} · ${formatINR(billPreview.amount)} · ${new Date(billPreview.expenseDate).toLocaleDateString("en-IN")}`
            : ""
        }
        maxWidth="lg"
      >
        {billPreview?.billUrl && !billFile.url && <p role="status">{billFile.error || "Loading bill…"}</p>}
        {billPreview?.billUrl && billFile.url && (
          <div className="space-y-3">
            {billPreview.billMimeType?.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={billFile.url}
                alt={billPreview.billFileName || "Expense bill"}
                className="max-h-[70vh] w-full rounded-xl border border-slate-200 object-contain bg-slate-50"
              />
            ) : (
              <iframe
                src={billFile.url}
                title={billPreview.billFileName || "Expense bill PDF"}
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
