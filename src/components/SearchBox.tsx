"use client";
import { Search, X } from "lucide-react";
export function SearchBox({ value, onChange, label, placeholder = label, className = "" }: {
  value: string; onChange: (value: string) => void; label: string; placeholder?: string; className?: string;
}) {
  return <div role="search" aria-label={label} className={`relative min-w-0 ${className}`}>
    <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    <input type="search" aria-label={label} value={value} maxLength={200} placeholder={placeholder} onChange={e => onChange(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-10 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none [&::-webkit-search-cancel-button]:appearance-none" />
    {value && <button type="button" aria-label={`Clear ${label.toLowerCase()}`} onClick={() => onChange("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-4 w-4" /></button>}
  </div>;
}
