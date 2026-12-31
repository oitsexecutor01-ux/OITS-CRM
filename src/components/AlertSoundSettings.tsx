"use client";

import { useRef, useState } from "react";
import { BellRing, Clock, Upload, Volume2, Play, Square } from "lucide-react";
import { defaultSoundPreferences, readMp3, type AlertKind, type SoundMode, type SoundPreferences } from "@/lib/alert-sounds";
import { useAlertSounds } from "./AlertSoundProvider";

const choices: { value: SoundMode; label: string }[] = [
  { value: "default", label: "System Default Sound" },
  { value: "custom", label: "Custom MP3 Sound" },
  { value: "silent", label: "Silent" },
];

export function AlertSoundSettings({ embedded = false }: { embedded?: boolean } = {}) {
  const { ready, preferences, storageError } = useAlertSounds();
  const body = (
    <div className="space-y-5">
      {storageError && <p role="alert" className="text-sm text-destructive">{storageError}</p>}
      {ready ? <SoundForm initial={preferences} /> : <p role="status" className="text-sm text-muted-foreground">Loading sound preferences…</p>}
    </div>
  );
  if (embedded) return body;
  return <section className="space-y-5 rounded-3xl border border-border bg-card p-5 text-card-foreground sm:p-8" aria-labelledby="alert-sound-heading">
    <div>
      <h2 id="alert-sound-heading" className="flex items-center gap-2 text-lg font-semibold"><BellRing className="h-5 w-5" /> Notification &amp; Sounds</h2>
      <p className="mt-2 text-sm text-muted-foreground">Choose separate notification and reminder sounds for your staff account on this device.</p>
    </div>
    {body}
  </section>;
}

function SoundForm({ initial }: { initial: SoundPreferences }) {
  const { preview, save, stop } = useAlertSounds();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const uploadRevision = useRef({ notification: 0, reminder: 0 });

  function update(kind: AlertKind, patch: Partial<SoundPreferences[AlertKind]>) {
    if ("mode" in patch) uploadRevision.current[kind]++;
    stop();
    setDraft(prev => ({ ...prev, [kind]: { ...prev[kind], ...patch } }));
    setMessage("");
    setError("");
  }

  async function upload(kind: AlertKind, file?: File) {
    if (!file) return;
    const revision = ++uploadRevision.current[kind];
    try {
      const selected = await readMp3(file);
      if (revision !== uploadRevision.current[kind]) return;
      update(kind, { file: selected, mode: "custom" });
    } catch (err) {
      if (revision !== uploadRevision.current[kind]) return;
      setError(err instanceof Error ? err.message : "Unable to read this file.");
      setMessage("");
    }
  }

  async function play(kind: AlertKind) {
    setError("");
    setMessage("");
    const result = await preview(kind, draft);
    if (result === "played") setMessage(`Playing ${kind} sound.`);
    else if (result === "muted") setMessage("This sound is muted.");
    else setError("Unable to play this sound. Choose a valid MP3 or enable audio in your browser.");
  }

  async function saveDraft() {
    setBusy(true); setMessage(""); setError("");
    try {
      // Release blobs for sounds that have been switched back to default
      // or Silent. No discarded upload is retained after saving.
      const next = { ...draft };
      for (const kind of ["notification", "reminder"] as const) {
        if (next[kind].mode !== "custom") next[kind] = { ...next[kind], file: null };
      }
      await save(next);
      setDraft(next);
      setMessage("Sound preferences saved for this staff account on this device.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save your sound settings.");
    } finally { setBusy(false); }
  }

  return <div className="space-y-5">
    <fieldset disabled={busy} className="space-y-5 disabled:opacity-60">
      {(["notification", "reminder"] as const).map(kind => {
        const choice = draft[kind];
        const label = kind === "notification" ? "Notification Sound" : "Reminder Sound";
        const Icon = kind === "notification" ? BellRing : Clock;
        return <fieldset key={kind} className="space-y-4 rounded-2xl border border-border p-4">
          <legend className="px-2 text-sm font-semibold"><span className="inline-flex items-center gap-2"><Icon className="h-4 w-4" />{label}</span></legend>
          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Sound enabled</span>
            <input type="checkbox" role="switch" checked={choice.enabled} onChange={event => update(kind, { enabled: event.target.checked })} className="h-5 w-5 accent-primary" />
          </label>
          <div className="space-y-2" role="radiogroup" aria-label={label + " type"}>
            {choices.map(option => <label key={option.value} className="flex cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-sm">
              <input type="radio" name={kind + "-sound-mode"} value={option.value} checked={choice.mode === option.value} onChange={() => update(kind, { mode: option.value })} className="h-4 w-4 accent-primary" />
              {option.label}
            </label>)}
          </div>
          {choice.mode === "custom" && <div className="space-y-2">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-border bg-muted/40 p-4 text-center text-sm">
              <Upload className="h-5 w-5" />
              <span className="font-semibold">{choice.file ? "Change MP3" : "Choose MP3"}</span>
              <span className="text-xs text-muted-foreground">From your computer or phone · Max 5 MB</span>
              <input aria-label={"Upload " + kind + " MP3"} type="file" accept=".mp3,audio/mpeg,audio/mp3" className="w-full max-w-full text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-card file:px-3 file:py-2 file:text-card-foreground" onChange={event => { void upload(kind, event.target.files?.[0]); event.target.value = ""; }} />
              {choice.file && <span className="max-w-full break-all font-medium">{choice.file.name}</span>}
            </label>
            {choice.file && <button type="button" onClick={() => update(kind, { file: null, mode: "default" })} className="text-xs font-semibold text-primary">Remove MP3</button>}
          </div>}
          <button type="button" disabled={!choice.enabled || choice.mode === "silent" || (choice.mode === "custom" && !choice.file) || draft.volume === 0} onClick={() => void play(kind)} className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm font-medium hover:bg-muted disabled:opacity-40"><Play className="h-4 w-4" /> Preview sound</button>
        </fieldset>;
      })}
      <div>
        <label htmlFor="alert-sound-volume" className="flex items-center gap-2 text-sm font-semibold"><Volume2 className="h-4 w-4" /> Sound Volume <span className="ml-auto tabular-nums">{draft.volume}%</span></label>
        <input id="alert-sound-volume" type="range" min={0} max={100} step={1} value={draft.volume} onChange={event => { stop(); setDraft(prev => ({ ...prev, volume: Number(event.target.value) })); setMessage(""); }} className="mt-3 w-full accent-primary" />
      </div>
    </fieldset>
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy} onClick={() => void saveDraft()} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? "Saving…" : "Save Preferences"}</button>
      <button type="button" disabled={busy} onClick={() => { uploadRevision.current.notification++; uploadRevision.current.reminder++; stop(); setDraft(defaultSoundPreferences()); setError(""); setMessage("Defaults selected. Save Preferences to apply."); }} className="rounded-xl border border-border px-4 py-2.5 text-sm font-medium">Reset to Default</button>
      <button type="button" onClick={() => { stop(); setMessage("Sound stopped."); }} className="inline-flex items-center gap-2 rounded-xl border border-border px-3 py-2.5 text-sm"><Square className="h-3.5 w-3.5" /> Stop</button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    <p className="text-xs leading-5 text-muted-foreground">MP3 playback lasts up to 30 seconds. Settings persist after signing out on this browser. When CRM is closed, the operating system controls device notification sound.</p>
  </div>;
}
