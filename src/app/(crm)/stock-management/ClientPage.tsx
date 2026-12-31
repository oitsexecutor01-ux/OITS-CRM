"use client";

import { Boxes, Clock, PackageCheck, ArrowLeftRight, AlertTriangle, ShieldCheck } from "lucide-react";

const PLANNED_HIGHLIGHTS = [
  {
    icon: PackageCheck,
    title: "Inventory Tracking",
    desc: "Monitor real-time stock quantities across warehouses and branches.",
  },
  {
    icon: ArrowLeftRight,
    title: "Stock In / Out Ledger",
    desc: "Record incoming batches, dispatches, and delivery handoffs seamlessly.",
  },
  {
    icon: AlertTriangle,
    title: "Low-Stock Alerts",
    desc: "Get notified automatically when critical items reach reorder levels.",
  },
];

export default function StockManagementClientPage() {
  return (
    <div className="relative flex min-h-[calc(100dvh-9rem)] w-full flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-sm">
      <video
        src="/production-workers-animation.mp4"
        autoPlay
        loop
        muted
        playsInline
        aria-label="Stock Management preview background animation"
        className="absolute inset-0 h-full w-full object-cover"
      />

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/35 to-slate-950/85" />

      <div className="relative z-10 p-5 sm:p-8">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md">
            <Boxes className="h-5 w-5" />
          </div>
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/95 px-3 py-0.5 text-xs font-semibold text-slate-950 shadow-xs">
              <Clock className="h-3.5 w-3.5" />
              Coming Soon
            </span>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white drop-shadow-sm sm:text-3xl">
              Stock Management
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-200 drop-shadow-xs">
              Track inventory levels, manage warehouse stock movements, and prevent stockouts
              directly from your CRM operations workspace.
            </p>
          </div>
        </div>
      </div>

      <div className="relative z-10 mx-5 my-auto grid gap-3 sm:mx-8 sm:grid-cols-3">
        {PLANNED_HIGHLIGHTS.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="rounded-2xl border border-white/15 bg-slate-950/70 p-4 text-white shadow-lg backdrop-blur-md"
            >
              <div className="flex items-center gap-2 text-amber-300">
                <Icon className="h-4 w-4" />
                <h2 className="text-sm font-semibold">{item.title}</h2>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-200">{item.desc}</p>
            </div>
          );
        })}
      </div>

      <div className="relative z-10 flex items-center gap-2 px-5 pb-5 text-xs text-slate-200 sm:px-8 sm:pb-6">
        <ShieldCheck className="h-4 w-4 text-emerald-400" />
        <span>Stock Management workspace is being prepared for your operations team.</span>
      </div>
    </div>
  );
}
