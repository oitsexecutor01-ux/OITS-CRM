import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import "./DataRecordCard.css";

export function CampaignRecordCardFrame({ title, subtitle, groupName, children }: {
  title: string; subtitle?: string | null; groupName?: string; children: ReactNode;
}) {
  return <li>
    <details name={groupName} className="data-record-card group rounded-xl border border-slate-200 bg-white shadow-sm transition-colors duration-300 motion-reduce:transition-none open:border-indigo-200">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-4 py-3 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-indigo-600 group-open:rounded-b-none sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block wrap-break-word font-semibold text-slate-900">{title}</span>
          {subtitle && <span className="mt-0.5 block wrap-break-word text-sm text-slate-600">{subtitle}</span>}
        </span>
        <ChevronDown aria-hidden="true" className="h-5 w-5 shrink-0 text-slate-500 transition-transform duration-300 motion-reduce:transition-none group-open:rotate-180" />
      </summary>
      <div className="min-h-0 min-w-0">{children}</div>
    </details>
  </li>;
}
