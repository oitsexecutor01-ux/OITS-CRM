"use client";

import { useEffect, useRef } from "react";
import { Check } from "lucide-react";

type Props = {
  phase?: "idle" | "assigning" | "assigned";
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
};

export function DartAssignButton({ phase = "idle", disabled, type = "submit", onClick }: Props) {
  const surface = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const plane = useRef<SVGSVGElement>(null);
  const text = phase === "assigned" ? "Assigned" : phase === "assigning" ? "Assigning…" : "Assign Task";

  useEffect(() => {
    if (phase === "idle" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!surface.current || !label.current || !plane.current) return;
    const animations: Animation[] = [];
    if (phase === "assigning") {
      animations.push(surface.current.animate([{ opacity: 1 }, { opacity: 0.7 }], {
        duration: 650, direction: "alternate", iterations: Infinity, easing: "ease-in-out",
      }));
    } else {
      const rectangle = "polygon(0% 0%,100% 0%,100% 50%,100% 100%,50% 100%,0% 100%,0% 50%)";
      const folded = "polygon(12% 35%,88% 12%,68% 88%,50% 62%,32% 78%,34% 52%,12% 35%)";
      animations.push(surface.current.animate([
        { clipPath: rectangle, opacity: 1, transform: "scale(1)" },
        { clipPath: folded, opacity: 1, transform: "scale(.65)", offset: 0.25 },
        { clipPath: folded, opacity: 0, transform: "scale(.4)", offset: 0.38 },
        { clipPath: rectangle, opacity: 0, transform: "scale(.94)", offset: 0.78 },
        { clipPath: rectangle, opacity: 1, transform: "scale(1)" },
      ], { duration: 1500, easing: "ease-in-out", fill: "forwards" }));
      animations.push(plane.current.animate([
        { opacity: 0, transform: "translate(-50%, -50%) scale(.35) rotate(12deg)" },
        { opacity: 0, transform: "translate(-50%, -50%) scale(.35) rotate(12deg)", offset: 0.25 },
        { opacity: 1, transform: "translate(-50%, -50%) scale(1) rotate(-8deg)", offset: 0.38 },
        { opacity: 1, transform: "translate(-65%, -35%) scale(.9) rotate(8deg)", offset: 0.48 },
        { opacity: 0, transform: "translate(135px, -120px) scale(.5) rotate(-25deg)", offset: 0.72 },
        { opacity: 0, transform: "translate(135px, -120px) scale(.5) rotate(-25deg)" },
      ], { duration: 1500, easing: "ease-in-out", fill: "forwards" }));
      animations.push(label.current.animate([
        { opacity: 1 }, { opacity: 0, offset: 0.12 }, { opacity: 0, offset: 0.82 }, { opacity: 1 },
      ], { duration: 1500, fill: "forwards" }));
    }
    return () => animations.forEach(animation => animation.cancel());
  }, [phase]);

  return (
    <button type={type} onClick={onClick} disabled={disabled || phase !== "idle"} aria-label={text} aria-busy={phase === "assigning"}
      className="group relative inline-flex h-12 min-w-40 shrink-0 items-center justify-center rounded-lg px-6 text-sm font-semibold text-primary-foreground transition-transform hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-500 disabled:cursor-default disabled:hover:translate-y-0 motion-reduce:transform-none"
      style={{ opacity: disabled && phase === "idle" ? 0.45 : 1, color: "var(--primary-foreground)" }}>
      <span ref={surface} aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-lg border border-indigo-600 transition-[filter] group-hover:brightness-110"
        style={{ background: "linear-gradient(180deg, var(--primary) 0%, var(--primary-hover) 100%)", boxShadow: "inset 0 1px 0 #ffffff25, 0 6px 16px color-mix(in srgb, var(--primary) 15%, transparent)" }} />
      <span ref={label} aria-hidden="true" className="relative inline-flex items-center gap-2">{phase === "assigned" && <Check className="h-4 w-4" />}{text}</span>
      <svg ref={plane} aria-hidden="true" viewBox="0 0 64 56" width="56" height="50" style={{ position: "absolute", left: "50%", top: "50%", opacity: 0, pointerEvents: "none", transform: "translate(-50%, -50%)", filter: "drop-shadow(0 3px 3px #0f172a22)" }}>
        <path d="M3 25 59 3 43 51 28 35Z" fill="var(--primary)" stroke="var(--chart-4)" strokeWidth=".6" />
        <path d="M3 25 59 3 28 35Z" fill="var(--chart-5)" />
        <path d="M28 35 59 3 22 43Z" fill="var(--chart-4)" />
        <path d="M28 35 43 51 59 3Z" fill="var(--chart-2)" />
      </svg>
      <span role="status" className="sr-only">{phase === "idle" ? "" : text}</span>
    </button>
  );
}
