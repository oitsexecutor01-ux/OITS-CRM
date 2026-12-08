"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

export function SearchableCompanySelect({ companies, value, onChange, disabled = false }: {
  companies: { id: string; name: string }[]; value: string; onChange: (id: string) => void; disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [query, setQuery] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = companies.find(company => company.id === value);
  const matches = companies.filter(company => company.name.toLocaleLowerCase().includes((query || "").trim().toLocaleLowerCase()));
  const results = matches.slice(0, 50);
  const activeIndex = Math.min(active, Math.max(0, results.length - 1));
  useEffect(() => {
    input.current?.setCustomValidity(selected || !query ? "" : "Choose a company from the search results.");
  }, [selected, query]);
  useEffect(() => {
    if (open) document.getElementById(`${id}-option-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, id]);
  function choose(companyId: string) { onChange(companyId); setQuery(null); setOpen(false); setActive(0); }
  return <div className="relative min-w-0" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }}>
    <label htmlFor={id} className="mb-1 block text-xs font-semibold text-slate-700">Company *</label>
    <div className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input ref={input} id={id} type="text" role="combobox" required autoComplete="off" disabled={disabled}
        aria-autocomplete="list" aria-expanded={open} aria-controls={`${id}-results`}
        aria-activedescendant={open && results.length ? `${id}-option-${activeIndex}` : undefined}
        value={query ?? selected?.name ?? ""} placeholder="Search & select company…"
        onFocus={() => { setOpen(true); setActive(0); }}
        onChange={event => { setQuery(event.target.value); onChange(""); setOpen(true); setActive(0); }}
        onKeyDown={event => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault(); setOpen(true);
            setActive(current => !open ? 0 : Math.max(0, Math.min(results.length - 1, current + (event.key === "ArrowDown" ? 1 : -1))));
          } else if (event.key === "Enter" && open) {
            event.preventDefault(); if (results[activeIndex]) choose(results[activeIndex].id);
          } else if (event.key === "Escape" && open) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
        }}
        className="block w-full min-w-0 rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-8 text-sm focus:border-indigo-500 focus:outline-none disabled:opacity-50" />
      <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
    </div>
    {open && !disabled && <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
      <div id={`${id}-results`} role="listbox" aria-label="Company search results" className="max-h-52 overflow-y-auto">
        {results.map((company, index) => <button key={company.id} id={`${id}-option-${index}`} type="button" role="option"
          aria-selected={company.id === value} tabIndex={-1} onMouseDown={event => event.preventDefault()} onClick={() => choose(company.id)}
          className={`flex w-full items-center justify-between gap-2 whitespace-normal px-3 py-2 text-left text-sm ${index === activeIndex ? "bg-indigo-50 text-indigo-700" : "text-slate-700 hover:bg-slate-50"}`}>
          <span className="min-w-0 break-words">{company.name}</span>{company.id === value && <Check aria-hidden="true" className="h-4 w-4 shrink-0" />}
        </button>)}
        {!results.length && <p role="status" className="px-3 py-3 text-sm text-slate-500">No matching companies.</p>}
      </div>
      {matches.length > 50 && <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">Showing 50 of {matches.length}. Type to narrow your search.</p>}
    </div>}
  </div>;
}
