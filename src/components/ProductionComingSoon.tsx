"use client";

import { useEffect, useRef, useState } from "react";
import { Factory, Clock, ShieldCheck, Volume2, VolumeX } from "lucide-react";

const COUNTDOWN_SECONDS = 2 * 24 * 60 * 60 + 5 * 60 * 60 + 20 * 60 + 10;
const COUNTDOWN_STORAGE_KEY = "oits-production-preview-deadline-v1";
const twoDigits = (value: number) => String(value).padStart(2, "0");

export function ProductionComingSoon() {
  const [remaining, setRemaining] = useState(COUNTDOWN_SECONDS);
  const [soundOn, setSoundOn] = useState(false);
  const audioRef = useRef<AudioContext | null>(null);
  const lastTickRef = useRef(remaining);

  const toggleSound = async () => {
    if (soundOn) {
      setSoundOn(false);
      return;
    }
    try {
      const context = audioRef.current ?? new AudioContext();
      audioRef.current = context;
      await context.resume();
      lastTickRef.current = remaining;
      setSoundOn(true);
    } catch {
      setSoundOn(false);
    }
  };

  useEffect(() => {
    const saved = Number(window.localStorage.getItem(COUNTDOWN_STORAGE_KEY));
    const hasSavedDeadline = Number.isFinite(saved) && saved > 0;
    const deadline = hasSavedDeadline
      ? saved
      : Date.now() + COUNTDOWN_SECONDS * 1000;
    if (!hasSavedDeadline) window.localStorage.setItem(COUNTDOWN_STORAGE_KEY, String(deadline));

    const update = () => setRemaining(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!soundOn || remaining === 0 || remaining === lastTickRef.current || document.hidden) {
      lastTickRef.current = remaining;
      return;
    }
    lastTickRef.current = remaining;
    const context = audioRef.current;
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(880, context.currentTime);
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.035, context.currentTime + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.08);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.09);
  }, [remaining, soundOn]);

  useEffect(() => () => {
    void audioRef.current?.close();
    audioRef.current = null;
  }, []);

  const days = Math.floor(remaining / 86400);
  const hours = Math.floor((remaining % 86400) / 3600);
  const minutes = Math.floor((remaining % 3600) / 60);
  const seconds = remaining % 60;

  return (
    <div className="relative flex min-h-[calc(100dvh-9rem)] w-full flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-sm">
      <video
        src="/production-workers-animation.mp4"
        autoPlay
        loop
        muted
        playsInline
        aria-label="Production warehouse operations animation showing workers near boxes, checking clipboards, and operating a forklift"
        className="absolute inset-0 h-full w-full object-cover"
      />

      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-slate-950/70 via-transparent to-slate-950/80" />

      <div className="relative z-10 p-5 sm:p-8">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md">
            <Factory className="h-5 w-5" />
          </div>
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/95 px-3 py-0.5 text-xs font-semibold text-slate-950 shadow-xs">
              <Clock className="h-3.5 w-3.5" />
              Coming Soon
            </span>
            <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-white drop-shadow-sm sm:text-3xl">
              Production — Coming Soon
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm text-slate-200 drop-shadow-xs">
              We&apos;re preparing the Production workspace for your operations team. Batch scheduling,
              line tracking, and quality checks will open here as soon as your workspace is launched.
            </p>
          </div>
        </div>
      </div>

      <div className="relative z-10 mx-5 mb-auto mt-6 w-fit max-w-full rounded-2xl border border-amber-300/40 bg-slate-950/75 px-5 py-4 text-white shadow-xl backdrop-blur-md sm:mx-8 sm:px-7 sm:py-5">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-amber-300">Production countdown</p>
        <div role="timer" aria-label="Production preview countdown" className="font-mono text-2xl font-bold tabular-nums tracking-tight sm:text-4xl">
          {days}D <span className="text-amber-300">:</span> {twoDigits(hours)}h <span className="text-amber-300">:</span> {twoDigits(minutes)}m <span className="text-amber-300">:</span> {twoDigits(seconds)}s
        </div>
        <button type="button" onClick={() => void toggleSound()} disabled={remaining === 0} aria-pressed={soundOn} className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 disabled:opacity-50">
          {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          {soundOn ? "Sound On" : "Turn Sound On"}
        </button>
        {remaining === 0 && <p className="mt-2 text-xs text-slate-200">Countdown complete. Watch for the launch announcement.</p>}
      </div>

      <div className="relative z-10 p-5 sm:p-8">
        <div className="inline-flex items-center gap-2.5 rounded-2xl border border-white/15 bg-slate-950/70 px-4 py-3 text-xs text-slate-100 backdrop-blur-md sm:text-sm">
          <ShieldCheck className="h-4 w-4 shrink-0 text-indigo-400" />
          <span>
            You will receive an in-app notification as soon as Production is available for your account.
          </span>
        </div>
      </div>
    </div>
  );
}
