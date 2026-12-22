"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { CrmMark } from "./CrmMark";
import "./LogoLoader.css";
import "./ReloadAnimation.css";

const duration = 1100;
const easing = "cubic-bezier(0.22, 1, 0.36, 1)";

function destination(content: HTMLElement) {
  for (const logo of content.querySelectorAll<SVGSVGElement>("[data-brand-logo]")) {
    const rect = logo.getBoundingClientRect();
    if (rect.width && rect.height) return rect;
  }
}

// Mounted above the router in both frontends, once per document.
export function ReloadAnimation({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState(true);
  const mover = useRef<HTMLDivElement>(null);
  const app = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!pending) return;
    const layer = mover.current!;
    const content = app.current!;
    const mark = layer.querySelector("svg")!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let flight: Animation | undefined;
    let rotation: Animation | undefined;
    let reveal: Animation | undefined;
    let disposed = false;
    let assembled = false;

    function finish() {
      if (!disposed) setPending(false);
    }

    function fly() {
      if (disposed || motion.matches) return finish();
      const target = destination(content);
      if (!target || !mark.animate) return finish();
      clearTimeout(timeout);

      // Keep the starting point fixed if a breakpoint changes mid-flight.
      const start = layer.getBoundingClientRect();
      Object.assign(layer.style, { position: "fixed", left: `${start.left}px`, top: `${start.top}px` });

      // Continue from the current angle even on a slow dashboard request.
      const spin = mark.getAnimations()[0]?.effect?.getComputedTiming();
      const angle = spin?.progress ?? 0;
      const remaining = angle > 0.6 ? 2 - angle : 1 - angle;
      // Match the incoming angular speed and end upright at zero speed.
      const slope = duration / Number(spin?.duration || 1400) / remaining;
      rotation = mark.animate([
        { transform: `rotate(${angle}turn)` },
        { transform: `rotate(${angle + remaining}turn)` },
      ], { duration, easing: `cubic-bezier(0.3, ${0.3 * slope}, 0.58, 1)`, fill: "both" });
      reveal = content.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing, fill: "both" });
      moveTo(target);
      rotation.onfinish = finish;
    }

    function moveTo(target: DOMRect) {
      const from = layer.getBoundingClientRect();
      flight?.cancel();
      const origin = layer.getBoundingClientRect();
      const transform = (rect: DOMRect) => {
        const x = rect.left + rect.width / 2 - origin.left - origin.width / 2;
        const y = rect.top + rect.height / 2 - origin.top - origin.height / 2;
        return `translate3d(${x}px, ${y}px, 0) scale(${rect.height / origin.height})`;
      };
      flight = layer.animate([{ transform: transform(from) }, { transform: transform(target) }], {
        duration: Math.max(0, duration - Number(rotation?.currentTime ?? 0)), easing, fill: "both",
      });
    }

    function resize() {
      if (!flight) return;
      const target = destination(content);
      if (target) moveTo(target);
    }

    function checkReady() {
      if (motion.matches) {
        frame = requestAnimationFrame(finish);
        return;
      }
      if (!assembled || content.querySelector(".oits-logo-loader, [data-dashboard-loading]")) return;
      observer.disconnect();
      frame = requestAnimationFrame(fly);
    }

    // The last connector finishes at 56% of the original three-second cycle.
    function onSpinStart(event: AnimationEvent) {
      if (event.animationName !== "crm-spin") return;
      assembled = true;
      checkReady();
    }

    const observer = new MutationObserver(checkReady);
    mark.addEventListener("animationstart", onSpinStart);
    layer.dataset.playing = "true";
    // Fail open on stalled requests so the underlying error/retry UI stays usable.
    const timeout = window.setTimeout(finish, 15000);
    motion.addEventListener("change", finish);
    window.addEventListener("resize", resize);
    if (motion.matches) checkReady();
    else observer.observe(content, { childList: true, subtree: true });

    return () => {
      disposed = true;
      mark.removeEventListener("animationstart", onSpinStart);
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      motion.removeEventListener("change", finish);
      window.removeEventListener("resize", resize);
      flight?.cancel();
      rotation?.cancel();
      reveal?.cancel();
    };
  }, [pending]);

  return (
    <>
      {pending && (
        <div className="crm-intro" role="status" aria-label="Loading OITS CRM">
          <div ref={mover}><CrmMark size={96} loading /></div>
        </div>
      )}
      <div ref={app} data-crm-ready={pending ? undefined : ""} inert={pending} aria-hidden={pending || undefined}>{children}</div>
    </>
  );
}
