"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { LogoLoader } from "@/components/LogoLoader";

// The root layout survives client navigation, so this runs once per document load.
export function ReloadAnimation({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<"pending" | "playing" | "done">("pending");
  const fallback = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setPhase("done");
        return;
      }
      setPhase("playing");
      // Recover if CSS fails to load or an animation end event is interrupted.
      fallback.current = setTimeout(() => setPhase("done"), 3500);
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(fallback.current);
    };
  }, []);

  const visible = phase !== "done";

  return (
    <>
      {visible && (
        <div
          className="oits-logo-reload"
          data-playing={phase === "playing"}
          onAnimationEnd={(event) => {
            if (event.animationName !== "oits-logo-cycle") return;
            clearTimeout(fallback.current);
            setPhase("done");
          }}
        >
          <LogoLoader fullScreen />
        </div>
      )}
      <div inert={visible} aria-hidden={visible || undefined} style={visible ? { visibility: "hidden" } : undefined}>
        {children}
      </div>
    </>
  );
}
