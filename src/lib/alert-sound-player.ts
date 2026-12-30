import { MAX_PLAYBACK_SECONDS, isSoundMuted, type AlertKind, type SoundPreferences, type SoundResult } from "./alert-sounds";

// One instance per authenticated AppShell. The audio context is unlocked by
// a user gesture, and is closed on logout/account change.
export class AlertSoundPlayer {
  private context: AudioContext | undefined;
  private sources = new Set<AudioScheduledSourceNode>();
  private buffers = new WeakMap<Blob, Promise<AudioBuffer>>();
  private revision = 0;

  private getContext() {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) throw new Error("Browser audio is unavailable.");
    if (!this.context || this.context.state === "closed") this.context = new AudioCtx();
    return this.context;
  }

  async unlock() {
    try {
      const ctx = this.getContext();
      if (ctx.state !== "running") await ctx.resume();
      return ctx.state === "running";
    } catch { return false; }
  }

  private decode(blob: Blob) {
    let promise = this.buffers.get(blob);
    if (!promise) {
      const ctx = this.getContext();
      promise = blob.arrayBuffer().then(bytes => ctx.decodeAudioData(bytes));
      this.buffers.set(blob, promise);
      void promise.catch(() => this.buffers.delete(blob));
    }
    return promise;
  }

  async validate(preferences: SoundPreferences) {
    for (const kind of ["notification", "reminder"] as const) {
      const choice = preferences[kind];
      if (choice.mode === "custom" && choice.file) {
        try { await this.decode(choice.file.blob); }
        catch { throw new Error(`Unable to play the ${kind} MP3. Choose a valid MP3 file.`); }
      }
    }
  }

  stop() {
    this.revision++;
    for (const source of this.sources) {
      try { source.stop(); } catch { /* Already ended. */ }
      source.disconnect();
    }
    this.sources.clear();
  }

  close() {
    this.stop();
    const ctx = this.context;
    this.context = undefined;
    this.buffers = new WeakMap();
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
  }

  private track(source: AudioScheduledSourceNode, gain: GainNode) {
    this.sources.add(source);
    source.connect(gain);
    source.onended = () => {
      this.sources.delete(source);
      source.disconnect();
      gain.disconnect();
    };
  }

  async play(kind: AlertKind, preferences: SoundPreferences): Promise<SoundResult> {
    if (isSoundMuted(preferences, kind)) return "muted";
    const ctx = this.context;
    if (ctx?.state !== "running") return "unavailable";
    const choice = preferences[kind];
    this.stop();
    const revision = this.revision;
    try {
      const volume = preferences.volume / 100;
      if (choice.mode === "custom") {
        if (!choice.file) return "unavailable";
        const buffer = await this.decode(choice.file.blob);
        if (revision !== this.revision || ctx.state !== "running") return "unavailable";
        const source = ctx.createBufferSource(), gain = ctx.createGain();
        source.buffer = buffer;
        gain.gain.value = volume;
        gain.connect(ctx.destination);
        this.track(source, gain);
        source.start(0, 0, Math.min(buffer.duration, MAX_PLAYBACK_SECONDS));
      } else {
        // Preserve the existing CRM alarm chime. A notification uses one
        // pass; a scheduled reminder uses the original three-pass alarm.
        const notes = [880, 1108.73, 1318.51];
        const tones = kind === "reminder" ? [...notes, ...notes, ...notes] : notes;
        tones.forEach((freq, idx) => {
          const start = ctx.currentTime + Math.floor(idx / notes.length) * 1.1 + (idx % notes.length) * 0.14;
          const osc = ctx.createOscillator(), gain = ctx.createGain();
          osc.type = "sine";
          osc.frequency.setValueAtTime(freq, start);
          gain.gain.setValueAtTime(0.001, start);
          gain.gain.exponentialRampToValueAtTime(Math.max(0.001, 0.22 * volume), start + 0.03);
          gain.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
          gain.connect(ctx.destination);
          this.track(osc, gain);
          osc.start(start);
          osc.stop(start + 0.36);
        });
      }
      return "played";
    } catch { return "unavailable"; }
  }
}
