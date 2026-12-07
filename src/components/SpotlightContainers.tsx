"use client";

import { useEffect, useRef, type ComponentProps, type PointerEvent } from "react";
import "./SpotlightContainers.css";

// Reuse the CRM's existing panel markup, including panels loaded after navigation.
const panelSelector = ':is(div, section, article, a, form).border:is(.rounded-xl, .rounded-2xl, .rounded-3xl), [data-spotlight-card]';

export function SpotlightContainers({ children, className, ...props }: ComponentProps<"main">) {
  const active = useRef(new Set<HTMLElement>());
  const frame = useRef(0);
  const pointer = useRef<{ x: number; y: number; target: Element; root: HTMLElement } | null>(null);

  const reset = () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    pointer.current = null;
    active.current.forEach(panel => panel.removeAttribute("data-spotlight-active"));
    active.current.clear();
  };

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    window.addEventListener("blur", reset);
    window.addEventListener("scroll", reset, { passive: true, capture: true });
    preference.addEventListener("change", reset);
    return () => {
      reset();
      window.removeEventListener("blur", reset);
      window.removeEventListener("scroll", reset, true);
      preference.removeEventListener("change", reset);
    };
  }, []);

  const move = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!(event.target instanceof Element)) return;
    pointer.current = { x: event.clientX, y: event.clientY, target: event.target, root: event.currentTarget };
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const point = pointer.current;
      if (!point) return;
      const next = new Set<HTMLElement>();
      let element: Element | null = point.target;
      while (element && element !== point.root && point.root.contains(element)) {
        if (element instanceof HTMLElement && element.matches(panelSelector) && !element.closest('[data-spotlight="off"]')) {
          const bounds = element.getBoundingClientRect();
          // Ignore badges, icon boxes, and compact action links.
          if (bounds.width >= 120 && bounds.height >= 64) {
            element.style.setProperty("--spotlight-x", `${point.x - bounds.left}px`);
            element.style.setProperty("--spotlight-y", `${point.y - bounds.top}px`);
            element.setAttribute("data-spotlight-active", "");
            next.add(element);
          }
        }
        element = element.parentElement;
      }
      active.current.forEach(panel => {
        if (!next.has(panel)) panel.removeAttribute("data-spotlight-active");
      });
      active.current = next;
    });
  };

  return <main {...props} className={`crm-spotlight-scope ${className ?? ""}`} onPointerMove={move} onPointerLeave={reset} onPointerCancel={reset}>{children}</main>;
}
