import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultSoundPreferences, isSoundMuted, MAX_SOUND_BYTES, newSoundAlerts,
  readMp3, RecentSoundAlerts, reminderSoundId, resolveReminderSoundPreferences,
  validateSoundPreferences, type AlertSnapshot,
} from "../src/lib/alert-sounds";

test("notification and reminder preferences start independently at system defaults", () => {
  const preferences = defaultSoundPreferences();
  assert.equal(preferences.volume, 80);
  assert.equal(preferences.notification.mode, "default");
  assert.equal(preferences.reminder.mode, "default");
  preferences.notification.enabled = false;
  assert.equal(isSoundMuted(preferences, "notification"), true);
  assert.equal(isSoundMuted(preferences, "reminder"), false);
  preferences.reminder.mode = "silent";
  assert.equal(isSoundMuted(preferences, "reminder"), true);
  preferences.reminder.mode = "default";
  preferences.volume = 0;
  assert.equal(isSoundMuted(preferences, "reminder"), true);
  assert.equal(defaultSoundPreferences().notification.enabled, true);
});

test("validates MP3 type, size and content signature, including OS without MIME", async () => {
  const mp3 = new File([new Uint8Array([0x49, 0x44, 0x33, 0])], "alarm.MP3");
  const sound = await readMp3(mp3);
  assert.equal(sound.name, mp3.name);
  assert.equal(sound.blob.type, "audio/mpeg");
  assert.equal(sound.blob.size, 4);
  await assert.rejects(readMp3(new File(["text"], "alarm.mp3")), /appear to be an MP3/);
  await assert.rejects(readMp3(new File(["ID3"], "alarm.wav")), /Choose a non-empty MP3/);
  await assert.rejects(readMp3(new File([], "alarm.mp3")), /Choose a non-empty MP3/);
  await assert.rejects(readMp3(new File([new Uint8Array(MAX_SOUND_BYTES + 1)], "alarm.mp3")), /up to 5 MB/);
  const preferences = defaultSoundPreferences();
  preferences.reminder.mode = "custom";
  assert.throws(() => validateSoundPreferences(preferences), /Choose a custom reminder MP3/);
  preferences.reminder.file = sound;
  assert.doesNotThrow(() => validateSoundPreferences(preferences));
  preferences.volume = 101;
  assert.throws(() => validateSoundPreferences(preferences), /volume/);
});

test("initial inbox is silent; fresh task, chat, announcements and due reminders use separate sounds", () => {
  const initial: AlertSnapshot = {
    items: [{ href: "/tasks", count: 2 }, { href: "/reminders", count: 1 }],
    notifications: [{ id: "old" }],
    announcements: [{ id: "a", isRead: false }],
    reminderAlerts: [{ id: "r", alarmId: "r:old" }],
  };
  assert.deepEqual(newSoundAlerts(null, initial), { notification: false, reminders: [] });
  assert.deepEqual(newSoundAlerts(initial, initial), { notification: false, reminders: [] });
  assert.deepEqual(newSoundAlerts(initial, { ...initial, items: [{ href: "/tasks", count: 3 }, ...initial.items.slice(1)] }), { notification: true, reminders: [] });
  assert.deepEqual(newSoundAlerts(initial, { ...initial, notifications: [{ id: "fresh" }] }), { notification: true, reminders: [] });
  assert.deepEqual(newSoundAlerts(initial, { ...initial, announcements: [{ id: "b", isRead: false }] }), { notification: true, reminders: [] });
  const snoozed = { ...initial, reminderAlerts: [{ id: "r", alarmId: "r:new" }] };
  assert.deepEqual(newSoundAlerts(initial, snoozed), { notification: false, reminders: ["r:new"] });
  assert.deepEqual(newSoundAlerts(snoozed, snoozed), { notification: false, reminders: [] });
});

test("push and refresh report the same occurrence; snoozing can sound again", () => {
  const tracked = new RecentSoundAlerts();
  const first = reminderSoundId("r1", new Date("2026-12-30T09:00:00Z"));
  assert.equal(first, reminderSoundId("r1", "2026-12-30T09:00:00Z"));
  assert.equal(tracked.claim([first]), true);
  assert.equal(tracked.claim([first]), false);
  const snoozed = reminderSoundId("r1", "2026-12-30T09:10:00Z");
  assert.equal(tracked.claim([first, snoozed]), true);
  assert.equal(tracked.claim([snoozed]), false);
  assert.equal(new RecentSoundAlerts().claim([first]), true);
});

test("resolves per-reminder custom MP3 overrides by reminder ID while preserving defaults for others", async () => {
  const custom = await readMp3(new File([new Uint8Array([0x49, 0x44, 0x33, 0])], "special.mp3"));
  const preferences = {
    ...defaultSoundPreferences(),
    reminderSounds: { "rem-1": custom },
  };
  const matched = resolveReminderSoundPreferences(preferences, [reminderSoundId("rem-1", "2026-12-30T09:00:00Z")]);
  assert.equal(matched.reminder.mode, "custom");
  assert.equal(matched.reminder.file?.name, "special.mp3");

  const fallback = resolveReminderSoundPreferences(preferences, [reminderSoundId("rem-2", "2026-12-30T09:00:00Z")]);
  assert.equal(fallback.reminder.mode, "default");
  assert.equal(fallback.reminder.file, null);
});
