"use client";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import { useEffect, useState } from "react";
import { MAX_SERVICE_TEXT, selectedServices, serviceChoice, toggleService, type ServiceCategory } from "@/lib/service-catalog";

export function ServicePicker({ value, onChange, required = true }: { value: string; onChange: (value: string) => void; required?: boolean }) {
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useLiveRefresh(["services"], () => setRetry(value => value + 1));
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/service-catalog", { cache: "no-store", signal: controller.signal }).then(async res => {
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load services");
      if (!controller.signal.aborted) { setCategories(json.categories); setError(""); }
    }).catch(err => { if (!controller.signal.aborted) setError(err.message || "Unable to load services"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);
  const active = categories.filter(category => category.active && category.services.some(item => item.active));
  const choices = new Set(active.flatMap(category => category.services.filter(item => item.active).map(item => serviceChoice(category, item))));
  const selected = selectedServices(value);
  const retained = selected.filter(item => !choices.has(item));
  const change = (choice: string, checked: boolean) => {
    const next = toggleService(value, choice, checked);
    if (next.length > MAX_SERVICE_TEXT) { setError("Too many services selected. Remove a selection before adding more."); return; }
    setError(""); onChange(next);
  };
  const firstChoice = choices.values().next().value;
  return <fieldset className="min-w-0 space-y-3 rounded-xl border border-slate-200 p-3">
    <legend className="px-1 text-xs font-semibold text-slate-700">Categories &amp; Services{required ? " *" : ""}</legend>
    <p className="text-xs text-slate-500">Select one or more services across categories. {selected.length} selected.</p>
    {loading && <p role="status" className="text-xs text-slate-500">Loading services…</p>}
    {error && <p role="alert" className="text-xs text-rose-600">{error} <button type="button" onClick={() => { setLoading(true); setRetry(value => value + 1); }} className="font-semibold underline">Retry</button></p>}
    {!loading && !error && !active.length && <p className="text-xs text-amber-700">No active services. Ask Founder, CEO, Director, GM or HR to add them.</p>}
    <div className="max-h-80 space-y-2 overflow-y-auto">
      {active.map(category => <details key={category.id} open className="rounded-lg border border-slate-100">
        <summary className="cursor-pointer bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-800">{category.name}</summary>
        <div className="grid gap-2 p-3 sm:grid-cols-2">{category.services.filter(item => item.active).map(item => {
          const choice = serviceChoice(category, item);
          return <label key={item.id} className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={selected.includes(choice)} required={required && !selected.length && choice === firstChoice} onChange={e => change(choice, e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600" /><span>{item.name}</span></label>;
        })}</div>
      </details>)}
      {retained.length > 0 && <div className="space-y-2 rounded-lg bg-amber-50 p-3"><p className="text-xs text-amber-800">Previously saved or scanned services (kept unless unchecked)</p>{retained.map(choice => <label key={choice} className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked onChange={e => change(choice, e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600" /><span>{choice}</span></label>)}</div>}
    </div>
  </fieldset>;
}
