"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, UserRound } from "lucide-react";
import { formatINR } from "@/lib/finance-format";

export type EligibleStaffOption = {
  id: string;
  name: string;
  email: string;
  roleTitle: string | null;
  department: string | null;
  wallet: {
    balance: number;
    totalAllocated: number;
    totalSpent: number;
  };
};

type Props = {
  staff: EligibleStaffOption[];
  value: string;
  onChange: (staffId: string) => void;
  placeholder?: string;
  disabled?: boolean;
};

export function SearchableStaffSelect({
  staff,
  value,
  onChange,
  placeholder = "Search and select active staff…",
  disabled = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => staff.find((s) => s.id === value) ?? null,
    [staff, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return staff;
    return staff.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.roleTitle || "").toLowerCase().includes(q) ||
        (s.department || "").toLowerCase().includes(q),
    );
  }, [staff, query]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleOutsideClick);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left text-sm transition hover:border-slate-300 focus:border-indigo-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
      >
        {selected ? (
          <span className="flex min-w-0 items-center gap-2">
            <UserRound className="h-4 w-4 shrink-0 text-indigo-600" />
            <span className="truncate font-medium text-slate-900">{selected.name}</span>
            <span className="hidden truncate text-xs text-slate-500 sm:inline">
              · Bal: {formatINR(selected.wallet.balance)}
            </span>
          </span>
        ) : (
          <span className="truncate text-slate-400">{placeholder}</span>
        )}
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute z-50 mt-1.5 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type name, email, or department…"
              className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>
          <ul role="listbox" className="max-h-60 overflow-y-auto py-1">
            {filtered.map((member) => {
              const isSelected = member.id === value;
              return (
                <li key={member.id} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(member.id);
                      setOpen(false);
                      setQuery("");
                    }}
                    className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition hover:bg-indigo-50 ${
                      isSelected ? "bg-indigo-50/70" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{member.name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {member.email}
                        {member.roleTitle ? ` · ${member.roleTitle}` : ""}
                        {member.department ? ` · ${member.department}` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`text-xs font-semibold ${
                          member.wallet.balance < 0 ? "text-rose-600" : "text-slate-600"
                        }`}
                      >
                        {formatINR(member.wallet.balance)}
                      </span>
                      {isSelected && <Check className="h-4 w-4 text-indigo-600" />}
                    </div>
                  </button>
                </li>
              );
            })}
            {!filtered.length && (
              <li className="px-3 py-6 text-center text-xs text-slate-500">
                No matching active staff found.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
