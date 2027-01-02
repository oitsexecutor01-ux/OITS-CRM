"use client";

import "./CelebrationLayer.css";
import { useEffect, useRef, useState } from "react";
import { CELEBRATE_EVENT, CELEBRATION_MS, celebrationSoundOn, type Celebration } from "@/lib/celebrate";
import { createParticles, drawParticles, type Particle } from "@/lib/celebration-particles";
import { playCelebrationSound } from "@/lib/celebration-sound";

/** Plays celebrate() effects above every page and pop-up. It never receives clicks. */
export function CelebrationLayer() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [card, setCard] = useState<(Celebration & { key: number }) | null>(null);

  useEffect(() => {
    let running: { particles: Particle[]; start: number }[] = [];
    let frame = 0;
    let cardTimer = 0;
    let origin: { x: number; y: number } | null = null;

    const draw = () => {
      const now = performance.now();
      const element = canvas.current;
      const ctx = element?.getContext("2d");
      running = running.filter(effect => now - effect.start < CELEBRATION_MS);
      if (!element || !ctx || !running.length) {
        frame = 0;
        running = [];
        if (element) element.width = element.height = 0;
        return;
      }
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.round(window.innerWidth * ratio), height = Math.round(window.innerHeight * ratio);
      if (element.width !== width || element.height !== height) { element.width = width; element.height = height; }
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      for (const effect of running) drawParticles(ctx, effect.particles, now - effect.start);
      frame = requestAnimationFrame(draw);
    };

    // Small effects start at the button that was pressed. A keyboard press has no pointer position, so use the button itself.
    const remember = (event: MouseEvent) => {
      if (event.detail > 0) { origin = { x: event.clientX, y: event.clientY }; return; }
      const box = (event.target as Element).getBoundingClientRect();
      origin = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    };
    const play = (event: Event) => {
      const celebration = (event as CustomEvent<Celebration>).detail;
      if (document.hidden) return;
      if (celebration.title) {
        setCard({ ...celebration, key: performance.now() });
        window.clearTimeout(cardTimer);
        cardTimer = window.setTimeout(() => setCard(null), CELEBRATION_MS);
      }
      if (celebrationSoundOn()) void playCelebrationSound(celebration.kind);
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const width = window.innerWidth, height = window.innerHeight;
      running.push({ start: performance.now(), particles: createParticles(celebration.kind, { width, height, origin: origin ?? { x: width / 2, y: height / 2 } }) });
      if (!frame) frame = requestAnimationFrame(draw);
    };
    window.addEventListener("click", remember, true);
    window.addEventListener(CELEBRATE_EVENT, play);
    return () => {
      window.removeEventListener("click", remember, true);
      window.removeEventListener(CELEBRATE_EVENT, play);
      window.clearTimeout(cardTimer);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <>
    <canvas ref={canvas} width={0} height={0} aria-hidden="true" data-celebration className="pointer-events-none fixed inset-0 z-[95] h-full w-full" />
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[22%] z-[96] flex justify-center px-4">
      {card && <div key={card.key} className="crm-celebration-card max-w-sm rounded-3xl border border-amber-300 bg-card px-8 py-6 text-center text-card-foreground shadow-2xl">
        <p className="text-2xl font-extrabold">{card.title}</p>
        {card.text && <p className="mt-1 break-words text-sm text-muted-foreground">{card.text}</p>}
      </div>}
    </div>
  </>;
}
