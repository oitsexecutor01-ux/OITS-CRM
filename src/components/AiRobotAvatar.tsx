"use client";

import { useEffect, useRef, useState } from "react";
import { BellRing, Bot, Clock } from "lucide-react";

export type RobotMood = "default" | "late" | "urgent";
export type RobotStyle = "sprout" | "oits";

export function AiRobotAvatar({
  className = "",
  mood = "default",
  style = "sprout",
  themeSync = false,
}: {
  className?: string;
  mood?: RobotMood;
  style?: RobotStyle;
  themeSync?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [moodFailed, setMoodFailed] = useState<Partial<Record<RobotMood, boolean>>>({});
  const rootRef = useRef<HTMLSpanElement>(null);
  const tiltRef = useRef<HTMLSpanElement>(null);

  const activeMood: RobotMood = mood !== "default" && !moodFailed[mood] ? mood : "default";
  const isSprout = style === "sprout";
  const src = isSprout
    ? activeMood === "late"
      ? "/ai/sprout-robot-late.png"
      : activeMood === "urgent"
        ? "/ai/sprout-robot-urgent.png"
        : "/ai/sprout-robot.png"
    : "/ai/oits-robot.png";

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (prefersReduced || failed) return;

    const handleMove = (event: PointerEvent) => {
      const root = rootRef.current;
      const tilt = tiltRef.current;
      if (!root || !tilt) return;
      const rect = root.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = event.clientX - cx;
      const dy = event.clientY - cy;
      const dist = Math.hypot(dx, dy) || 1;
      const maxShift = Math.min(1, dist / 260);
      const tx = (dx / dist) * 5 * maxShift;
      const ty = (dy / dist) * 3.5 * maxShift;
      const rot = (dx / dist) * 8 * maxShift;
      tilt.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg)`;
    };

    window.addEventListener("pointermove", handleMove, { passive: true });
    return () => window.removeEventListener("pointermove", handleMove);
  }, [failed]);

  // Softly adapt avatar glow/ring to the active CRM theme when enabled
  const themeRingStyle = themeSync
    ? {
        filter: "drop-shadow(0 2px 8px color-mix(in srgb, var(--primary, #f59e0b) 55%, transparent))",
      }
    : undefined;

  return (
    <span
      ref={rootRef}
      aria-hidden="true"
      className={`relative inline-flex flex-col items-center justify-end bg-transparent select-none ${className}`}
    >
      {failed ? (
        <Bot className="h-full w-full p-2 text-primary" />
      ) : (
        <>
          <span
            ref={tiltRef}
            className="pointer-events-none flex h-[90%] w-full items-end justify-center transition-transform duration-150 ease-out"
            style={themeRingStyle}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt=""
              draggable={false}
              onError={() => {
                if (isSprout && activeMood !== "default") {
                  setMoodFailed((prev) => ({ ...prev, [activeMood]: true }));
                } else {
                  setFailed(true);
                }
              }}
              className={`sprout-robot-float pointer-events-none h-full w-auto max-w-full object-contain ${
                isSprout ? "[image-rendering:pixelated]" : ""
              }`}
            />
          </span>
          {!isSprout && activeMood !== "default" && (
            <span
              className={`pointer-events-none absolute right-1 top-2 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white shadow-md ${
                activeMood === "urgent"
                  ? "bg-amber-500 text-white animate-pulse"
                  : "bg-rose-500 text-white"
              }`}
            >
              {activeMood === "urgent" ? (
                <BellRing className="h-2.5 w-2.5" />
              ) : (
                <Clock className="h-2.5 w-2.5" />
              )}
            </span>
          )}
          <span
            className="sprout-robot-shadow pointer-events-none mt-0.5 h-2 w-[56%] rounded-full"
            style={{
              background:
                "radial-gradient(ellipse at center, rgba(15, 23, 42, 0.22) 0%, rgba(15, 23, 42, 0) 70%)",
            }}
          />
        </>
      )}
    </span>
  );
}
