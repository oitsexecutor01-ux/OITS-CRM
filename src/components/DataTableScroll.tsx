"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function DataTableScroll({ children }: { children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(0);
  const [limit, setLimit] = useState(0);

  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const sync = () => {
      setPosition(element.scrollLeft);
      setLimit(Math.max(0, element.scrollWidth - element.clientWidth));
    };
    const observer = new ResizeObserver(sync);
    observer.observe(element);
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    element.addEventListener("scroll", sync, { passive: true });
    sync();
    return () => { observer.disconnect(); element.removeEventListener("scroll", sync); };
  }, []);

  const move = (direction: number) => {
    const element = viewport.current;
    if (element) element.scrollBy({ left: direction * element.clientWidth * 0.75,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };
  const buttonStyle = "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 disabled:opacity-35";

  // Clip rounded corners without creating a scroll ancestor for the sticky toolbar.
  // The app header is 65px tall; the toolbar stays beneath it within this table.
  return <div className="min-w-0 w-full max-w-full overflow-clip rounded-2xl border border-slate-200 bg-white">
    {limit > 0 && <div className="sticky top-[65px] z-20 flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 shadow-sm">
      <button type="button" aria-label="Scroll data table left" aria-controls="data-table-scroll" disabled={position <= 1} onClick={() => move(-1)} className={buttonStyle}><ChevronLeft size={18} /></button>
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-[11px] text-slate-500">
        Scroll table left / right
        <input type="range" aria-label="Data table horizontal scroll" aria-controls="data-table-scroll" min={0} max={limit} step={1} value={Math.min(position, limit)}
          onChange={event => { if (viewport.current) viewport.current.scrollLeft = Number(event.target.value); }}
          className="h-5 w-full min-w-0 cursor-ew-resize accent-indigo-600" />
      </label>
      <button type="button" aria-label="Scroll data table right" aria-controls="data-table-scroll" disabled={position >= limit - 1} onClick={() => move(1)} className={buttonStyle}><ChevronRight size={18} /></button>
    </div>}
    <div ref={viewport} id="data-table-scroll" role="region" aria-label="Scrollable Data table" tabIndex={0}
      className="min-w-0 w-full max-w-full overflow-x-auto overscroll-x-contain focus-visible:outline-2 focus-visible:outline-indigo-500"
      style={{ WebkitOverflowScrolling: "touch" }}>
      {children}
    </div>
  </div>;
}
