"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type BirdsEffect = { destroy: () => void };
type VantaWindow = Window & {
  VANTA?: { BIRDS: (options: Record<string, unknown>) => BirdsEffect };
};

export function LoginBirdsBackground() {
  const container = useRef<HTMLDivElement>(null);
  const [threeReady, setThreeReady] = useState(false);
  const [birdsReady, setBirdsReady] = useState(false);

  useEffect(() => {
    if (!threeReady || !birdsReady || !container.current) return;

    const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let effect: BirdsEffect | undefined;

    const updateEffect = () => {
      effect?.destroy();
      effect = undefined;
      if (motionPreference.matches || !container.current) return;

      try {
        effect = (window as VantaWindow).VANTA?.BIRDS({
          el: container.current,
          mouseControls: true,
          touchControls: false,
          gyroControls: false,
          minHeight: 200,
          minWidth: 200,
          scale: 1,
          scaleMobile: 2,
          backgroundColor: 0x1c1811,
          backgroundAlpha: 0,
          color1: 0xc49a6c,
          color2: 0x756655,
          colorMode: "varianceGradient",
          birdSize: 1.2,
          wingSpan: 24,
          speedLimit: 4,
          separation: 40,
          alignment: 35,
          cohesion: 30,
          quantity: window.innerWidth < 768 ? 3 : 4,
        });
      } catch {
        // Keep the static background when WebGL is unavailable.
        container.current?.querySelector("canvas")?.remove();
      }
    };

    updateEffect();
    motionPreference.addEventListener("change", updateEffect);
    return () => {
      motionPreference.removeEventListener("change", updateEffect);
      effect?.destroy();
    };
  }, [threeReady, birdsReady]);

  return (
    <>
      <div ref={container} aria-hidden="true" className="pointer-events-none absolute inset-0" />
      <Script
        src="https://cdn.jsdelivr.net/npm/three@0.134.0/build/three.min.js"
        strategy="afterInteractive"
        onReady={() => setThreeReady(true)}
      />
      {threeReady && (
        <Script
          src="https://cdn.jsdelivr.net/npm/vanta@0.5.24/dist/vanta.birds.min.js"
          strategy="afterInteractive"
          onReady={() => setBirdsReady(true)}
        />
      )}
    </>
  );
}
