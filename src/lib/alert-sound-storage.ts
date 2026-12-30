import { defaultSoundPreferences, validateSoundPreferences, type SoundPreferences } from "./alert-sounds";

// Store both MP3 blobs and settings atomically; localStorage is too small
// for two 5 MB audio files. Account ID is the key (never a shared global setting).
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("oits-crm-alert-sounds", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("staff");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Sound storage is unavailable."));
    request.onblocked = () => reject(new Error("Close other CRM tabs and try again."));
  });
}

export async function loadSoundPreferences(userId: string): Promise<SoundPreferences> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction("staff", "readonly").objectStore("staff").get(userId);
      request.onsuccess = () => {
        try {
          const preferences = request.result as SoundPreferences | undefined;
          if (preferences) validateSoundPreferences(preferences);
          resolve(preferences || defaultSoundPreferences());
        } catch { resolve(defaultSoundPreferences()); }
      };
      request.onerror = () => reject(request.error || new Error("Unable to load your sound settings."));
    });
  } finally { db.close(); }
}

export async function saveSoundPreferences(userId: string, preferences: SoundPreferences) {
  validateSoundPreferences(preferences);
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("staff", "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error || new Error("Unable to save sound settings."));
      transaction.onerror = () => reject(transaction.error || new Error("Unable to save sound settings."));
      transaction.objectStore("staff").put(preferences, userId);
    });
  } finally { db.close(); }
}
