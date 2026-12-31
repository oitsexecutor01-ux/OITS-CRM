"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { defaultSoundPreferences, RecentSoundAlerts, resolveReminderSoundPreferences, validateSoundPreferences, type AlertKind, type CustomSound, type SoundPreferences, type SoundResult } from "@/lib/alert-sounds";
import { loadSoundPreferences, saveSoundPreferences } from "@/lib/alert-sound-storage";
import { AlertSoundPlayer } from "@/lib/alert-sound-player";

const unavailable = async (): Promise<SoundResult> => "unavailable";
type AlertSoundContext = {
  preferences: SoundPreferences;
  ready: boolean;
  storageError: string;
  save: (preferences: SoundPreferences) => Promise<void>;
  saveReminderSound: (reminderId: string, sound: CustomSound | null) => Promise<void>;
  preview: (kind: AlertKind, preferences?: SoundPreferences) => Promise<SoundResult>;
  notify: (kind: AlertKind, ids?: string[]) => Promise<SoundResult>;
  stop: () => void;
};
const Context = createContext<AlertSoundContext>({
  preferences: defaultSoundPreferences(),
  ready: false,
  storageError: "",
  save: async () => { throw new Error("Sign in to save sound settings."); },
  saveReminderSound: async () => { throw new Error("Sign in to save sound settings."); },
  preview: unavailable,
  notify: unavailable,
  stop: () => {},
});

export function AlertSoundProvider({ userId, children }: { userId?: string; children: ReactNode }) {
  const [preferences, setPreferences] = useState(defaultSoundPreferences);
  const [ready, setReady] = useState(false);
  const [storageError, setStorageError] = useState("");
  const [player] = useState(() => new AlertSoundPlayer());
  const [seen] = useState(() => new RecentSoundAlerts());
  const current = useRef<SoundPreferences | null>(null);
  const active = useRef(false);

  useEffect(() => {
    if (!userId) return;
    active.current = true;
    let cancelled = false;
    void loadSoundPreferences(userId).then(saved => {
      if (cancelled) return;
      current.current = saved;
      setPreferences(saved);
    }).catch(() => {
      if (cancelled) return;
      current.current = defaultSoundPreferences();
      setStorageError("Browser storage is unavailable. Sound preferences may not be saved.");
    }).finally(() => { if (!cancelled) setReady(true); });
    const unlock = () => { void player.unlock(); };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      cancelled = true;
      active.current = false;
      current.current = null;
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      player.close();
    };
  }, [userId, player]);

  const save = useCallback(async (next: SoundPreferences) => {
    if (!userId || !active.current) throw new Error("Sign in to save sound settings.");
    validateSoundPreferences(next);
    await player.validate(next);
    if (!active.current) throw new Error("Your session changed. Please sign in again.");
    await saveSoundPreferences(userId, next);
    if (!active.current) return;
    player.stop();
    current.current = next;
    setPreferences(next);
    setStorageError("");
  }, [player, userId]);

  const saveReminderSound = useCallback(async (reminderId: string, sound: CustomSound | null) => {
    if (!userId || !active.current) throw new Error("Sign in to save sound settings.");
    const base = current.current ?? defaultSoundPreferences();
    if (sound) {
      await player.validate({ ...defaultSoundPreferences(), reminder: { enabled: true, mode: "custom", file: sound } });
    }
    if (!active.current) throw new Error("Your session changed. Please sign in again.");
    const nextSounds = { ...(base.reminderSounds || {}) };
    if (sound) nextSounds[reminderId] = sound;
    else delete nextSounds[reminderId];
    const next: SoundPreferences = { ...base, reminderSounds: nextSounds };
    validateSoundPreferences(next);
    await saveSoundPreferences(userId, next);
    if (!active.current) return;
    current.current = next;
    setPreferences(next);
    setStorageError("");
  }, [player, userId]);

  const preview = useCallback(async (kind: AlertKind, draft?: SoundPreferences): Promise<SoundResult> => {
    if (!active.current) return "unavailable";
    const selected = draft ?? current.current;
    if (!selected) return "unavailable";
    await player.unlock();
    return active.current ? player.play(kind, selected) : "unavailable";
  }, [player]);

  const notify = useCallback(async (kind: AlertKind, ids?: string[]): Promise<SoundResult> => {
    if (!active.current || !current.current) return "unavailable";
    if (ids?.length && !seen.claim(ids.map(id => `${kind}:${id}`))) return "duplicate";
    const selected = kind === "reminder" ? resolveReminderSoundPreferences(current.current, ids) : current.current;
    return player.play(kind, selected);
  }, [player, seen]);

  const stop = useCallback(() => { player.stop(); }, [player]);

  return <Context.Provider value={{ preferences, ready, storageError, save, saveReminderSound, preview, notify, stop }}>{children}</Context.Provider>;
}

export function useAlertSounds() { return useContext(Context); }
