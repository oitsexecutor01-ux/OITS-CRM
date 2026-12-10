"use client";

import React, { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronRight, RotateCcw, X, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import "./QuickFlow.css";

export const FLOW_STEPS = [
  { step: 1, label: "Data", shortLabel: "Data", hint: "Save company details", href: "/data" },
  { step: 2, label: "Campaigns", shortLabel: "Campaigns", hint: "Plan outreach & select leads", href: "/campaigns" },
  { step: 3, label: "Leads", shortLabel: "Leads", hint: "Qualify & prepare quotation", href: "/leads" },
  { step: 4, label: "Enquiry", shortLabel: "Enquiry", hint: "Negotiate, win or repeat", href: "/enquiries" },
  { step: 5, label: "Clients", shortLabel: "Clients", hint: "Convert & onboard", href: "/clients" },
];

const STORAGE_KEY = "oits_crm_sales_flow_v3_done";

const EMPTY_STEPS: number[] = [];
const CHANGE_EVENT = "oits-quick-flow-change";

function subscribeToSteps(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function readStepsSnapshot() {
  try {
    return localStorage.getItem(STORAGE_KEY) || "[]";
  } catch {
    return "[]";
  }
}

function useCompletedSteps(): [number[], (steps: number[]) => void] {
  const snapshot = useSyncExternalStore(subscribeToSteps, readStepsSnapshot, () => "[]");
  let completed = EMPTY_STEPS;
  try {
    const parsed: unknown = JSON.parse(snapshot);
    if (Array.isArray(parsed)) {
      completed = FLOW_STEPS.map((item) => item.step).filter((step) => parsed.includes(step));
    }
  } catch {
    // Ignore invalid saved progress.
  }
  return [completed, (steps) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(steps));
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
      // Storage may be unavailable in private browsing.
    }
  }];
}

function matchesStep(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function SidebarQuickActionLink({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const isActive = FLOW_STEPS.some((s) => matchesStep(pathname, s.href));

  return (
    <div className="mb-2">
      <Link
        href={FLOW_STEPS[0].href}
        onClick={() => onNavigate?.()}
        className={cn(
          "flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-all",
          isActive
            ? "border-indigo-500 bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
            : "border-slate-800 bg-slate-900/70 text-indigo-300 hover:bg-slate-800/80 hover:text-white"
        )}
      >
        <span className="flex items-center gap-3">
          <Zap className="h-4 w-4 shrink-0" />
          <span className="hidden sm:inline">Quick Actions</span>
        </span>
        <span
          className={cn(
            "rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider",
            isActive ? "bg-white/20 text-white" : "bg-indigo-500/15 text-indigo-400"
          )}
        >
          5 Steps
        </span>
      </Link>
    </div>
  );
}

export function MainQuickFlowPipeline() {
  const pathname = usePathname();
  const router = useRouter();
  const [completed, persistCompleted] = useCompletedSteps();

  const activeIdx = FLOW_STEPS.findIndex((s) => matchesStep(pathname, s.href));
  if (activeIdx === -1) {
    return null;
  }

  const currentStep = FLOW_STEPS[activeIdx];
  const nextStep = FLOW_STEPS[activeIdx + 1];

  const handleCompleteAndNext = () => {
    const updated = completed.includes(currentStep.step)
      ? completed
      : [...completed, currentStep.step];
    persistCompleted(updated);

    if (nextStep) {
      router.push(nextStep.href);
    }
  };

  const handleReset = () => {
    persistCompleted([]);
    router.push(FLOW_STEPS[0].href);
  };

  return (
    <div className="quick-flow-pipeline shrink-0 border-b border-slate-200/80 bg-slate-50/95 backdrop-blur-xs z-20">
      <div className="mx-auto w-full max-w-7xl px-3 py-2.5 sm:px-6 sm:pt-4 sm:pb-3 lg:px-8">
        <div className="mb-2 hidden items-center justify-between px-1 sm:flex">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-600" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Quick Actions Pipeline
            </span>
            <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-600">
              {completed.length}/{FLOW_STEPS.length} Done
            </span>
          </div>

          <div className="flex items-center gap-2">
            {completed.length > 0 && (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-200/70 hover:text-slate-700 transition"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={handleCompleteAndNext}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white shadow-xs hover:bg-indigo-700 transition"
            >
              {nextStep ? (
                <span>Done Step {currentStep.step} → Step {nextStep.step}</span>
              ) : (
                <>
                  <Check className="h-3 w-3" />
                  <span>Complete Step 5</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="quick-flow-panel overflow-x-auto rounded-xl border border-slate-200/90 bg-white p-1 shadow-xs sm:rounded-2xl sm:p-2">
          {/* Desktop / Tablet: 5-step pipeline */}
          <div className="hidden min-w-max items-center gap-2 sm:flex lg:min-w-0">
            {FLOW_STEPS.map((item, idx) => {
              const isActive = idx === activeIdx;
              const isDone = completed.includes(item.step);

              return (
                <React.Fragment key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={isActive ? "step" : undefined}
                    data-active={isActive}
                    data-flow-step={item.step}
                    className={cn(
                      "quick-flow-step flex min-w-[185px] flex-1 items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition-all lg:min-w-0",
                      isActive
                        ? "border-indigo-100 bg-indigo-50/80 shadow-2xs"
                        : "border-transparent hover:bg-slate-50"
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          "quick-flow-number flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors",
                          isDone && !isActive
                            ? "border border-emerald-200 bg-emerald-50 text-emerald-600"
                            : isActive
                            ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                            : "border border-slate-200 bg-slate-100 text-slate-400"
                        )}
                      >
                        {isDone && !isActive ? <Check className="h-3.5 w-3.5" /> : `0${item.step}`}
                      </span>
                      <div className="min-w-0">
                        <div
                          className={cn(
                            "quick-flow-title truncate text-xs font-semibold lg:text-sm",
                            isActive ? "text-indigo-700" : "text-slate-600"
                          )}
                        >
                          Step {item.step}: {item.label}
                        </div>
                        <div className="quick-flow-hint truncate text-[11px] text-slate-400">
                          {item.hint}
                        </div>
                      </div>
                    </div>

                    {isActive && (
                      <span className="quick-flow-current shrink-0 text-[9px] font-bold uppercase tracking-wider text-indigo-500">
                        Current
                      </span>
                    )}
                  </Link>

                  {idx < FLOW_STEPS.length - 1 && (
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                  )}
                </React.Fragment>
              );
            })}
          </div>

          {/* Mobile: Five equal steps with compact Done/Next control */}
          <div className="flex items-center justify-between gap-2 sm:hidden">
            <div className="grid min-w-0 flex-1 grid-cols-5 gap-1">
              {FLOW_STEPS.map((item, idx) => {
                const isActive = idx === activeIdx;
                const isDone = completed.includes(item.step);

                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "step" : undefined}
                    data-active={isActive}
                    data-flow-step={item.step}
                    className={cn(
                      "quick-flow-step flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 rounded-lg border px-1 py-1.5 transition-all",
                      isActive
                        ? "border-indigo-200 bg-indigo-50 shadow-2xs"
                        : "border-transparent hover:bg-slate-50"
                    )}
                  >
                    <span
                      className={cn(
                        "quick-flow-number flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                        isDone && !isActive
                          ? "bg-emerald-100 text-emerald-700"
                          : isActive
                          ? "bg-indigo-600 text-white"
                          : "border border-slate-200 bg-slate-100 text-slate-400"
                      )}
                    >
                      {isDone && !isActive ? <Check className="h-3 w-3" /> : item.step}
                    </span>
                    <span
                      className={cn(
                        "quick-flow-title block w-full truncate text-center text-[10px] font-semibold",
                        isActive ? "text-indigo-700" : "text-slate-600"
                      )}
                    >
                      {item.shortLabel}
                    </span>
                  </Link>
                );
              })}
            </div>

            <button
              type="button"
              onClick={handleCompleteAndNext}
              className="shrink-0 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-indigo-700 transition"
            >
              {nextStep ? `Next →` : `Done ✓`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function MobileStickyQuickActions() {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [completed, setCompleted] = useCompletedSteps();

  const activeIdx = FLOW_STEPS.findIndex((s) => matchesStep(pathname, s.href));
  const currentStep = activeIdx !== -1 ? FLOW_STEPS[activeIdx] : null;
  const nextStep = activeIdx !== -1 ? FLOW_STEPS[activeIdx + 1] : null;

  const handleCompleteAndNext = () => {
    if (!currentStep) return;
    const updated = completed.includes(currentStep.step)
      ? completed
      : [...completed, currentStep.step];
    setCompleted(updated);
    setOpen(false);
    if (nextStep) {
      router.push(nextStep.href);
    }
  };

  return (
    <div className="lg:hidden">
      {open && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/30 backdrop-blur-[1px]"
          onClick={() => setOpen(false)}
        />
      )}

      <div className="fixed bottom-[calc(100px+env(safe-area-inset-bottom,0px))] left-4 z-40 flex flex-col items-start gap-2 sm:left-6">
        {open && (
          <div className="quick-flow-panel w-64 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xl">
            <div className="mb-2 flex items-center justify-between px-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Quick Actions · 5 Steps
              </span>
              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-600">
                {completed.length}/{FLOW_STEPS.length}
              </span>
            </div>

            <div className="space-y-1">
              {FLOW_STEPS.map((item, idx) => {
                const isActive = idx === activeIdx;
                const isDone = completed.includes(item.step);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive ? "step" : undefined}
                    data-active={isActive}
                    data-flow-step={item.step}
                    onClick={() => setOpen(false)}
                    className={cn(
                      "quick-flow-step flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold transition",
                      isActive
                        ? "bg-indigo-50 text-indigo-700"
                        : "text-slate-700 hover:bg-slate-50"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "quick-flow-number flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold",
                          isDone && !isActive
                            ? "bg-emerald-100 text-emerald-700"
                            : isActive
                            ? "bg-indigo-600 text-white"
                            : "bg-slate-100 text-slate-500"
                        )}
                      >
                        {isDone && !isActive ? <Check className="h-3 w-3" /> : item.step}
                      </span>
                      <span className="quick-flow-title">
                        Step {item.step}: {item.label}
                      </span>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                  </Link>
                );
              })}
            </div>

            {currentStep && (
              <button
                type="button"
                onClick={handleCompleteAndNext}
                className="mt-2 flex w-full items-center justify-center gap-1 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 transition"
              >
                {nextStep
                  ? `Done Step ${currentStep.step} → Step ${nextStep.step}`
                  : "Complete Step 5 ✓"}
              </button>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-indigo-600 px-4 text-xs font-bold text-white shadow-lg shadow-indigo-600/35 hover:bg-indigo-700 active:scale-95 transition"
          aria-label="Quick Actions"
        >
          {open ? <X className="h-4 w-4" /> : <Zap className="h-4 w-4" />}
          <span className="hidden sm:inline">Quick Actions</span>
        </button>
      </div>
    </div>
  );
}
