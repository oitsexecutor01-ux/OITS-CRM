"use client";

import { useEffect, useState } from "react";
import { Tags, Plus, Trash2, ChevronDown } from "lucide-react";
import { formatINR } from "@/lib/finance-format";
import { FINANCE_CATEGORY_ICONS, FinanceCategoryIcon } from "@/lib/finance-category-icons";

type Category = {
  id: string;
  name: string;
  type: "INCOME" | "EXPENSE";
  color: string;
  icon?: string;
  budgetLimit: number | null;
  spentAmount?: number;
  remainingAmount?: number | null;
  _count?: { transactions: number };
};

export default function FinanceCategoriesPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<"INCOME" | "EXPENSE">("EXPENSE");
  const [color, setColor] = useState("#6366f1");
  const [icon, setIcon] = useState("tag");
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [budgetLimit, setBudgetLimit] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/finance/categories", { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Unable to load categories.");
        setCategories(data.categories || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load categories.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/finance/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          type,
          color,
          icon,
          budgetLimit: budgetLimit ? Number(budgetLimit) : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to create category.");
      setCategories((prev) => [...prev, data.category]);
      setName("");
      setIcon("tag");
      setIconPickerOpen(false);
      setBudgetLimit("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to create category.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      const res = await fetch(`/api/finance/categories/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Unable to delete category.");
      setCategories((prev) => prev.filter((c) => c.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to delete category.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-600 text-white">
          <Tags className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Finance Categories</h1>
          <p className="text-xs text-slate-500">Organize income & expense categories with optional budget limits.</p>
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}

      <form onSubmit={handleCreate} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Category name *"
            className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <select value={type} onChange={(e) => setType(e.target.value as "INCOME" | "EXPENSE")} className="rounded-xl border border-slate-200 px-3 py-2 text-sm">
            <option value="EXPENSE">Expense</option>
            <option value="INCOME">Income</option>
          </select>
          <input
            type="number"
            min="1"
            step="0.01"
            value={budgetLimit}
            onChange={(e) => setBudgetLimit(e.target.value)}
            placeholder="Budget limit (optional)"
            className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
          />
          <div className="flex items-center gap-2">
            <label className="text-xs text-slate-600">Color</label>
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded border border-slate-200" />
          </div>
          <button
            type="button"
            onClick={() => setIconPickerOpen((prev) => !prev)}
            className="inline-flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            <span className="inline-flex items-center gap-2">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg" style={{ backgroundColor: `${color}1f`, color }}>
                <FinanceCategoryIcon name={icon} className="h-3.5 w-3.5" />
              </span>
              <span className="truncate">{FINANCE_CATEGORY_ICONS.find((i) => i.key === icon)?.label ?? "Icon"}</span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
          </button>
          <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
            <Plus className="h-4 w-4" />
            {saving ? "Adding…" : "Add Category"}
          </button>
        </div>
        {iconPickerOpen && (
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-6 lg:grid-cols-8">
            {FINANCE_CATEGORY_ICONS.map(({ key, label, Icon }) => {
              const selected = icon === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setIcon(key);
                    setIconPickerOpen(false);
                  }}
                  className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-[11px] transition ${
                    selected
                      ? "border-indigo-500 bg-indigo-50 font-semibold text-indigo-700"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="w-full truncate text-center">{label}</span>
                </button>
              );
            })}
          </div>
        )}
      </form>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {loading && <p className="text-sm text-slate-500">Loading categories…</p>}
        {categories.map((cat) => {
          const spent = cat.spentAmount ?? 0;
          const remaining =
            cat.remainingAmount !== undefined
              ? cat.remainingAmount
              : cat.budgetLimit !== null
              ? cat.budgetLimit - spent
              : null;
          const pct = cat.budgetLimit ? Math.min(100, Math.round((spent / Math.max(1, cat.budgetLimit)) * 100)) : 0;
          return (
            <div key={cat.id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-start justify-between">
                <div className="flex items-start gap-3">
                  <span
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={{ backgroundColor: `${cat.color}1f`, color: cat.color }}
                  >
                    <FinanceCategoryIcon name={cat.icon} className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="font-semibold text-slate-900">{cat.name}</p>
                    <p className="text-xs text-slate-500">
                      {cat.type === "INCOME" ? "Income" : "Expense"} · {cat._count?.transactions ?? 0} txns
                    </p>
                  </div>
                </div>
                <button type="button" onClick={() => void handleDelete(cat.id)} aria-label={`Delete ${cat.name}`} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-1.5 border-t border-slate-100 pt-2.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>{cat.type === "INCOME" ? "Received" : "Spent"}</span>
                  <span className="font-semibold text-slate-900">{formatINR(spent)}</span>
                </div>
                {cat.budgetLimit !== null && (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>Budget</span>
                      <span className="font-medium text-indigo-600">{formatINR(cat.budgetLimit)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className={`h-full rounded-full ${remaining !== null && remaining < 0 ? "bg-rose-500" : "bg-emerald-500"}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex justify-between font-semibold">
                      <span className="text-slate-600">Balance / Remaining</span>
                      <span className={remaining !== null && remaining < 0 ? "text-rose-600" : "text-emerald-600"}>
                        {remaining !== null && remaining < 0
                          ? `Over by ${formatINR(Math.abs(remaining))}`
                          : formatINR(remaining ?? 0)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
