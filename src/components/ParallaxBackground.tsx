"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import "./ParallaxBackground.css";

const symbols = [
  { char: "◇", x: 7, y: 14, depth: 14, size: 62 },
  { char: "⬡", x: 28, y: 9, depth: 28, size: 38 },
  { char: "◎", x: 73, y: 16, depth: 40, size: 52 },
  { char: "△", x: 92, y: 32, depth: 22, size: 68 },
  { char: "+", x: 47, y: 27, depth: 46, size: 36 },
  { char: "□", x: 16, y: 43, depth: 34, size: 40 },
  { char: "◇", x: 61, y: 49, depth: 18, size: 58 },
  { char: "⬡", x: 85, y: 65, depth: 38, size: 44 },
  { char: "◎", x: 8, y: 76, depth: 26, size: 48 },
  { char: "+", x: 36, y: 70, depth: 42, size: 42 },
  { char: "△", x: 57, y: 88, depth: 30, size: 56 },
  { char: "□", x: 91, y: 91, depth: 16, size: 46 },
];

export function ParallaxBackground() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference) and (any-pointer: fine)");
    let frame = 0;
    let x = 0;
    let y = 0;
    let targetX = 0;
    let targetY = 0;

    const animate = () => {
      x += (targetX - x) * 0.075;
      y += (targetY - y) * 0.075;
      element.style.setProperty("--parallax-x", x.toFixed(4));
      element.style.setProperty("--parallax-y", y.toFixed(4));
      frame = Math.abs(targetX - x) + Math.abs(targetY - y) > 0.001
        ? requestAnimationFrame(animate) : 0;
    };
    const start = () => { if (!frame) frame = requestAnimationFrame(animate); };
    const move = (event: PointerEvent) => {
      if (!motion.matches || event.pointerType === "touch") return;
      targetX = (event.clientX / window.innerWidth - 0.5) * 2;
      targetY = (event.clientY / window.innerHeight - 0.5) * 2;
      start();
    };
    const reset = () => { targetX = 0; targetY = 0; start(); };
    const preferenceChanged = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      x = y = targetX = targetY = 0;
      element.style.setProperty("--parallax-x", "0");
      element.style.setProperty("--parallax-y", "0");
    };

    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", reset);
    window.addEventListener("blur", reset);
    motion.addEventListener("change", preferenceChanged);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", reset);
      window.removeEventListener("blur", reset);
      motion.removeEventListener("change", preferenceChanged);
    };
  }, []);

  return (
    <div ref={root} className="crm-parallax" aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) => (
        <span key={`snow-${index}`} className="crm-snowflake" style={{
          left: `${4 + index * 8}%`,
          "--snow-size": `${2 + index % 3}px`,
          "--snow-duration": `${22 + index % 5 * 3}s`,
          "--snow-delay": `${-index * 4.7}s`,
          "--snow-drift": `${index % 2 === 0 ? 24 : -24}px`,
        } as CSSProperties} />
      ))}
      {symbols.map((symbol, index) => (
        <span key={index} className="crm-parallax__layer" style={{
          left: `${symbol.x}%`, top: `${symbol.y}%`,
          "--depth": `${symbol.depth}px`, "--symbol-size": `${symbol.size}px`,
          "--float-duration": `${12 + index % 5 * 2}s`, "--float-delay": `${-index * 1.7}s`,
        } as CSSProperties}>
          <span className="crm-parallax__symbol">{symbol.char}</span>
        </span>
      ))}
    </div>
  );
}
