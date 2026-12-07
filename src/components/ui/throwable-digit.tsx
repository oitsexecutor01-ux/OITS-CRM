"use client";

import { useCallback, useEffect, useRef, type PointerEvent } from "react";

export function ThrowableDigit({ digit }: { digit: string }) {
  const origin = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const frame = useRef(0);
  const motion = useRef({ x: 0, y: 0, vx: 0, vy: 0 });
  const drag = useRef<{ id: number; x: number; y: number; time: number } | null>(null);

  const paint = useCallback(() => {
    if (button.current) {
      button.current.style.transform = `translate3d(${motion.current.x}px, ${motion.current.y}px, 0)`;
    }
  }, []);

  const reset = useCallback(() => {
    cancelAnimationFrame(frame.current);
    drag.current = null;
    motion.current = { x: 0, y: 0, vx: 0, vy: 0 };
    button.current?.removeAttribute("data-moved");
    button.current?.removeAttribute("data-dragging");
    paint();
  }, [paint]);

  useEffect(() => {
    window.addEventListener("resize", reset);
    return () => {
      cancelAnimationFrame(frame.current);
      window.removeEventListener("resize", reset);
    };
  }, [reset]);

  function bounds() {
    const rect = origin.current!.getBoundingClientRect();
    return {
      left: 8 - rect.left,
      right: window.innerWidth - rect.right - 8,
      top: 8 - rect.top,
      bottom: window.innerHeight - rect.bottom - 8,
    };
  }

  function release(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id !== event.pointerId) return;
    const idle = performance.now() - drag.current.time;
    drag.current = null;
    event.currentTarget.removeAttribute("data-dragging");
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (idle > 100 || event.type === "pointercancel") {
      motion.current.vx = 0;
      motion.current.vy = 0;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let previous = performance.now();
    const limits = bounds();
    function tick(now: number) {
      const dt = Math.min((now - previous) / 1000, 0.032);
      previous = now;
      const m = motion.current;
      m.vy += 1800 * dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.x < limits.left || m.x > limits.right) {
        m.x = Math.max(limits.left, Math.min(limits.right, m.x));
        m.vx *= -0.55;
      }
      if (m.y < limits.top || m.y > limits.bottom) {
        m.y = Math.max(limits.top, Math.min(limits.bottom, m.y));
        m.vy *= -0.5;
        if (Math.abs(m.vy) < 65) m.vy = 0;
      }
      m.vx *= Math.exp(-3 * dt);
      paint();
      if (m.y >= limits.bottom && m.vy === 0 && Math.abs(m.vx) < 5) return;
      frame.current = requestAnimationFrame(tick);
    }
    frame.current = requestAnimationFrame(tick);
  }

  return (
    <span ref={origin} className="not-found-digit">
      <button
        ref={button}
        type="button"
        className="not-found-throw"
        aria-label={`${digit}: drag to throw; press Enter or double-click to reset`}
        onDoubleClick={reset}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " " || event.key === "Escape") {
            event.preventDefault();
            reset();
          }
        }}
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0) return;
          cancelAnimationFrame(frame.current);
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.setAttribute("data-moved", "true");
          event.currentTarget.setAttribute("data-dragging", "true");
          motion.current.vx = motion.current.vy = 0;
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now() };
        }}
        onPointerMove={(event) => {
          const last = drag.current;
          if (last?.id !== event.pointerId) return;
          const now = performance.now();
          const dt = Math.max((now - last.time) / 1000, 0.008);
          const dx = event.clientX - last.x;
          const dy = event.clientY - last.y;
          const m = motion.current;
          const limits = bounds();
          m.x = Math.max(limits.left, Math.min(limits.right, m.x + dx));
          m.y = Math.max(limits.top, Math.min(limits.bottom, m.y + dy));
          m.vx = Math.max(-2400, Math.min(2400, dx / dt));
          m.vy = Math.max(-2400, Math.min(2400, dy / dt));
          drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, time: now };
          paint();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={(event) => {
          if (drag.current?.id === event.pointerId) reset();
        }}
      >
        <span className="not-found-float" aria-hidden="true">{digit}</span>
      </button>
    </span>
  );
}
