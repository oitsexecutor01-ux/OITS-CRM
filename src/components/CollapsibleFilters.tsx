import type { ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";

export function CollapsibleFilters({ date, activeCount = 0, children }: { date: string; activeCount?: number; children: ReactNode }) {
  const dateLabel = new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" }).format(new Date(`${date}T00:00:00Z`));
  return <details className="group min-w-0 rounded-2xl border border-border bg-card shadow-2xs">
    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
      <SlidersHorizontal className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="font-semibold">Filters</span>
      {activeCount > 0 && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary" aria-label={`${activeCount} active filters`}>{activeCount}</span>}
      <span className="min-w-0 flex-1 truncate text-right text-xs text-muted-foreground">{dateLabel}</span>
      <span className="sr-only group-open:hidden">Expand filters</span>
      <span className="sr-only hidden group-open:inline">Minimize filters</span>
      <ChevronDown className="h-4 w-4 shrink-0 transition-transform motion-reduce:transition-none group-open:rotate-180" aria-hidden="true" />
    </summary>
    <div className="border-t border-border p-4">{children}</div>
  </details>;
}
