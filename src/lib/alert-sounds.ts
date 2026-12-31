export type AlertKind = "notification" | "reminder";
export type SoundMode = "default" | "custom" | "silent";
export type CustomSound = { name: string; blob: Blob };
export type SoundChoice = { enabled: boolean; mode: SoundMode; file: CustomSound | null };
export type SoundPreferences = Record<AlertKind, SoundChoice> & {
  volume: number;
  reminderSounds?: Record<string, CustomSound>;
};
export type SoundResult = "played" | "muted" | "unavailable" | "duplicate";

export const MAX_SOUND_BYTES = 5 * 1024 * 1024;
export const MAX_PLAYBACK_SECONDS = 30;

export function defaultSoundPreferences(): SoundPreferences {
  return {
    notification: { enabled: true, mode: "default", file: null },
    reminder: { enabled: true, mode: "default", file: null },
    volume: 80,
  };
}

export function isSoundMuted(preferences: SoundPreferences, kind: AlertKind) {
  const choice = preferences[kind];
  return !choice.enabled || choice.mode === "silent" || preferences.volume === 0;
}

export async function readMp3(file: File): Promise<CustomSound> {
  if (!/\.mp3$/i.test(file.name) || file.size === 0 || file.size > MAX_SOUND_BYTES) {
    throw new Error("Choose a non-empty MP3 file up to 5 MB.");
  }
  // MIME type reported by the OS is not authoritative. Check an ID3 header
  // or an MPEG audio frame sync, then the player verifies actual decoding.
  const bytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const id3 = bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33;
  const frame = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
  if (!id3 && !frame) throw new Error("This file does not appear to be an MP3.");
  return { name: file.name, blob: file.slice(0, file.size, "audio/mpeg") };
}

export function validateSoundPreferences(preferences: SoundPreferences) {
  if (!Number.isFinite(preferences.volume) || preferences.volume < 0 || preferences.volume > 100) {
    throw new Error("Choose a volume between 0 and 100.");
  }
  for (const kind of ["notification", "reminder"] as const) {
    const choice = preferences[kind];
    if (choice.mode === "custom" && !choice.file) throw new Error(`Choose a custom ${kind} MP3 or select System Default.`);
  }
}

// The same scheduled occurrence has the same key for Web Push and live
// refresh. Snoozing changes remindAt and therefore creates a fresh alarm.
export function reminderSoundId(id: string, remindAt: Date | string) {
  return `${id}:${new Date(remindAt).toISOString()}`;
}

export function resolveReminderSoundPreferences(preferences: SoundPreferences, ids?: string[]): SoundPreferences {
  if (!ids?.length || !preferences.reminderSounds) return preferences;
  for (const alarmId of ids) {
    const reminderId = alarmId.split(":")[0];
    const custom = reminderId ? preferences.reminderSounds[reminderId] : undefined;
    if (custom) {
      return {
        ...preferences,
        reminder: {
          ...preferences.reminder,
          mode: "custom",
          file: custom,
        },
      };
    }
  }
  return preferences;
}

export type AlertSnapshot = {
  items: { href: string; count: number }[];
  notifications: { id: string }[];
  announcements: { id: string; isRead: boolean }[];
  reminderAlerts?: { id: string; alarmId: string }[];
};

export function newSoundAlerts(previous: AlertSnapshot | null, next: AlertSnapshot) {
  if (!previous) return { notification: false, reminders: [] as string[] };
  const oldCounts = new Map(previous.items.map(item => [item.href, item.count]));
  const oldNotifications = new Set(previous.notifications.map(item => item.id));
  const oldAnnouncements = new Set(previous.announcements.filter(item => !item.isRead).map(item => item.id));
  const oldReminders = new Set((previous.reminderAlerts || []).map(item => item.alarmId));
  return {
    notification: next.items.some(item => item.href !== "/reminders" && item.count > (oldCounts.get(item.href) ?? 0))
      || next.notifications.some(item => !oldNotifications.has(item.id))
      || next.announcements.some(item => !item.isRead && !oldAnnouncements.has(item.id)),
    reminders: (next.reminderAlerts || []).filter(item => !oldReminders.has(item.alarmId)).map(item => item.alarmId),
  };
}

export class RecentSoundAlerts {
  private seen = new Set<string>();
  claim(ids: string[]) {
    const fresh = ids.some(id => !this.seen.has(id));
    for (const id of ids) this.seen.add(id);
    while (this.seen.size > 256) this.seen.delete(this.seen.values().next().value!);
    return fresh;
  }
}
