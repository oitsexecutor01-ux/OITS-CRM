"use client";

import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { useTheme } from "@/components/ThemeProvider";
import "./DaylightDial.css";

const clamp = (value: number) => Math.max(0, Math.min(1, value));

// Original artwork and interaction inspired by the supplied Daylight Dial reference.
function PixelIcon({ sun }: { sun: boolean }) {
  return (
    <svg className={sun ? "daylight-dial-sun" : "daylight-dial-moon"} viewBox="0 0 133 133" aria-hidden="true">
      {Array.from({ length: 361 }, (_, index) => {
        const x = index % 19 - 9;
        const y = Math.floor(index / 19) - 9;
        const distance = Math.hypot(x, y);
        const star = (x === -5 && y >= -4 && y <= -2) || (y === -3 && x >= -6 && x <= -4);
        const visible = sun
          ? distance < 5.5 || ((x === 0 || y === 0 || Math.abs(x) === Math.abs(y)) && distance > 7 && distance < 9.5)
          : (distance < 7.5 && Math.hypot(x + 3.2, y + 3.1) > 7.6) || star || (x === 0 && y === -8);
        if (!visible) return null;
        const shade = clamp((x + y + 15) / 30);
        const color = sun
          ? `hsl(${46 - shade * 35} 78% ${74 - shade * 25}%)`
          : `hsl(${244 - shade * 6} ${24 + shade * 18}% ${91 - shade * 36}%)`;
        return <rect key={index} x={(x + 9) * 7} y={(y + 9) * 7} width="6.3" height="6.3" rx=".8" fill={color} style={{ transitionDelay: `${(index % 7) * 15}ms` }} />;
      })}
    </svg>
  );
}

type Gesture = { x: number; y: number; angle: number; progress: number; moved: boolean };
function pointerAngle(event: PointerEvent<HTMLButtonElement>) {
  const box = event.currentTarget.getBoundingClientRect();
  return Math.atan2(event.clientX - box.left - box.width / 2, box.top + box.height / 2 - event.clientY) * 180 / Math.PI;
}

export function DaylightDial() {
  const { theme, setTheme } = useTheme();
  const [dragProgress, setDragProgress] = useState<number | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const dark = theme === "dark";
  const progress = dragProgress ?? (dark ? 0 : 1);
  const previewDark = progress < .5;
  const angle = -55 + progress * 110;

  function move(event: PointerEvent<HTMLButtonElement>) {
    const start = gesture.current;
    if (!start || (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5)) return;
    start.moved = true;
    let delta = pointerAngle(event) - start.angle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    setDragProgress(clamp(start.progress + delta / 110));
  }

  function finish(cancelled = false) {
    if (gesture.current?.moved) {
      suppressClick.current = true;
      if (!cancelled) setTheme(previewDark ? "dark" : "light");
    }
    gesture.current = null;
    setDragProgress(null);
  }

  return (
    <div className={"daylight-dial-scene"} data-mode={previewDark ? "dark" : "light"} data-dragging={dragProgress !== null}
      style={{ "--rotation": `${angle}deg` } as CSSProperties}>
      <div className={"daylight-dial-assembly"}>
        <div className={"daylight-dial-dots"} aria-hidden="true">
          {Array.from({ length: 17 }, (_, index) => <i key={index} data-active={Math.abs(index / 16 - progress) < .05} style={{ "--angle": `${-65 + index * 8.125}deg` } as CSSProperties} />)}
        </div>
        <div className={"daylight-dial-glowTrack"} aria-hidden="true"><span /></div>
        <button type="button" role="switch" aria-checked={dark} aria-label="Dark mode" aria-describedby="daylight-instructions"
          className={"daylight-dial-dial"}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            suppressClick.current = false;
            gesture.current = { x: event.clientX, y: event.clientY, angle: pointerAngle(event), progress, moved: false };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={move}
          onPointerUp={() => finish()}
          onPointerCancel={() => finish(true)}
          onLostPointerCapture={() => { if (gesture.current) finish(true); }}
          onClick={(event) => {
            if (suppressClick.current && event.detail !== 0) { suppressClick.current = false; return; }
            suppressClick.current = false;
            setTheme(dark ? "light" : "dark");
          }}
          onKeyDown={(event) => {
            if (["ArrowLeft", "ArrowDown", "ArrowRight", "ArrowUp", "Home", "End"].includes(event.key)) {
              event.preventDefault();
              suppressClick.current = false;
              setTheme(["ArrowLeft", "ArrowDown", "Home"].includes(event.key) ? "dark" : "light");
            }
          }}>
          <span className={"daylight-dial-face"} />
          <span className={"daylight-dial-rim"} />
          <span className={"daylight-dial-artwork"}><PixelIcon sun /><PixelIcon sun={false} /></span>
          <span className={"daylight-dial-rotor"}><span className={"daylight-dial-indicator"} /></span>
        </button>
      </div>
    </div>
  );
}
