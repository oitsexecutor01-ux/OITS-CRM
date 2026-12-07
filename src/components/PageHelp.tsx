"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info, X } from "lucide-react";
import { PAGE_HELP } from "@/lib/page-help";

export function PageHelp({ page }: { page: string }) {
  const content = PAGE_HELP[page];
  const [open, setOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    const trigger = triggerRef.current;
    const previousOverflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
      trigger?.focus();
    };
  }, [open]);

  if (!content) return null;

  return <>
    <span className="group relative ml-2 inline-flex align-middle text-sm font-normal tracking-normal">
      <button
        ref={triggerRef}
        type="button"
        aria-label={`Help for ${content.title}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-describedby={`${id}-tooltip`}
        onClick={() => setOpen(true)}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:text-indigo-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
      >
        <Info className="h-5 w-5" strokeWidth={1.8} aria-hidden="true" />
      </button>
      <span id={`${id}-tooltip`} role="tooltip" className="pointer-events-none absolute left-0 top-full z-40 mt-1 w-max max-w-56 rounded-lg bg-slate-900 px-3 py-2 text-xs text-white opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
        How to use this page
      </span>
    </span>
    {open && createPortal(
      <dialog
        ref={dialogRef}
        id={id}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        className="page-help-dialog fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-900/50 sm:inset-y-0 sm:left-auto sm:right-0 sm:h-dvh sm:max-h-dvh sm:w-[26rem] sm:max-w-[90vw] sm:rounded-none"
        onCancel={() => setOpen(false)}
        onClose={() => setOpen(false)}
        onClick={event => {
          if (event.target !== event.currentTarget) return;
          const rect = event.currentTarget.getBoundingClientRect();
          if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) setOpen(false);
        }}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-5">
          <div>
            <p className="mb-1 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-indigo-600"><Info className="h-4 w-4" aria-hidden="true" />Page guide</p>
            <h2 id={`${id}-title`} className="text-xl font-bold">{content.title}</h2>
          </div>
          <button type="button" autoFocus aria-label="Close page help" onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-500"><X className="h-5 w-5" aria-hidden="true" /></button>
        </div>
        <div className="space-y-7 px-6 py-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] text-sm font-normal leading-relaxed tracking-normal">
          <p id={`${id}-description`} className="text-slate-600">{content.description}</p>
          <section aria-labelledby={`${id}-features`}>
            <h3 id={`${id}-features`} className="mb-4 font-semibold">What you can do</h3>
            <dl className="space-y-4">{content.features.map(([title, description]) => <div key={title}><dt className="font-semibold text-slate-900">{title}</dt><dd className="mt-1 text-slate-600">{description}</dd></div>)}</dl>
          </section>
          <section aria-labelledby={`${id}-steps`}>
            <h3 id={`${id}-steps`} className="mb-3 font-semibold">How to use</h3>
            <ol className="list-decimal space-y-2 pl-5 text-slate-600">{content.steps.map(step => <li key={step} className="pl-1">{step}</li>)}</ol>
          </section>
          {content.access && <section aria-labelledby={`${id}-access`} className="rounded-xl bg-slate-50 p-4"><h3 id={`${id}-access`} className="mb-2 font-semibold">Access & visibility</h3><p className="text-slate-600">{content.access}</p></section>}
        </div>
      </dialog>, document.body,
    )}
  </>;
}
