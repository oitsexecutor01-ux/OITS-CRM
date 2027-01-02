"use client";

import { useState } from "react";
import { PartyPopper, Volume2, VolumeX } from "lucide-react";
import { celebrate, celebrationSoundOn, saveCelebrationSound } from "@/lib/celebrate";

export function CelebrationSettings() {
  const [sound, setSound] = useState(() => typeof window !== "undefined" && celebrationSoundOn());
  const toggle = () => {
    saveCelebrationSound(!sound);
    setSound(!sound);
    if (!sound) celebrate("task"); // Lets the person see and hear what they turned on.
  };
  return <section className="space-y-5 rounded-3xl border border-border bg-card p-5 sm:p-8" aria-labelledby="celebration-heading">
    <div><h2 id="celebration-heading" className="flex items-center gap-2 text-lg font-semibold text-card-foreground"><PartyPopper className="h-5 w-5" />Celebration effects</h2><p className="mt-2 text-sm text-muted-foreground">Party paper plays when you finish work, win a deal or get a payment. Saved on this browser.</p></div>
    <div className="flex items-center justify-between gap-4"><div><p className="font-medium text-card-foreground">Celebration sound</p><p className="text-sm text-muted-foreground">{sound ? "On" : "Off"}</p></div>
      <button type="button" role="switch" aria-label="Celebration sound" aria-checked={sound} onClick={toggle} className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-medium ${sound ? "border-primary bg-primary text-primary-foreground" : "border-border bg-muted text-muted-foreground"}`}>{sound ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}{sound ? "On" : "Off"}</button>
    </div>
  </section>;
}
