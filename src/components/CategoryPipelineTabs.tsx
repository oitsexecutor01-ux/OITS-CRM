"use client";

import { useEffect, useState } from "react";
import type { ServiceCategory } from "@/lib/service-catalog";

export const UNCATEGORIZED_PIPELINE = "__uncategorized__";

export function useServiceCategories() {
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/service-catalog", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) return;
        const json = await res.json();
        if (Array.isArray(json.categories) && !controller.signal.aborted) {
          setCategories(json.categories.filter((c: ServiceCategory) => c.active));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return categories;
}

export function CategoryPipelineTabs({
  categories,
  activeId,
  onChange,
  counts,
  totalCount,
  uncategorizedCount,
}: {
  categories: ServiceCategory[];
  activeId: string;
  onChange: (id: string) => void;
  counts: Record<string, number>;
  totalCount: number;
  uncategorizedCount: number;
}) {
  if (categories.length === 0) return null;
  const tabClass = (selected: boolean) =>
    `inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition ${
      selected
        ? "border-indigo-600 bg-indigo-600 text-white shadow-xs"
        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
    }`;
  const countClass = (selected: boolean) =>
    `rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
      selected ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
    }`;

  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Category pipelines">
      <button type="button" role="tab" aria-selected={activeId === "all"} onClick={() => onChange("all")} className={tabClass(activeId === "all")}>
        <span>All Pipelines</span>
        <span className={countClass(activeId === "all")}>{totalCount}</span>
      </button>
      {categories.map((cat) => {
        const selected = activeId === cat.id;
        return (
          <button key={cat.id} type="button" role="tab" aria-selected={selected} onClick={() => onChange(cat.id)} className={tabClass(selected)}>
            <span>{cat.name}</span>
            <span className={countClass(selected)}>{counts[cat.id] ?? 0}</span>
          </button>
        );
      })}
      {uncategorizedCount > 0 && (
        <button
          type="button"
          role="tab"
          aria-selected={activeId === UNCATEGORIZED_PIPELINE}
          onClick={() => onChange(UNCATEGORIZED_PIPELINE)}
          className={tabClass(activeId === UNCATEGORIZED_PIPELINE)}
        >
          <span>Uncategorized</span>
          <span className={countClass(activeId === UNCATEGORIZED_PIPELINE)}>{uncategorizedCount}</span>
        </button>
      )}
    </div>
  );
}
