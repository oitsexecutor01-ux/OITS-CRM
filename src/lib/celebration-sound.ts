import type { CelebrationKind } from "./celebrate";

let context: AudioContext | undefined;

/** Under a second, made in the browser so there is no file to load. Only called when the sound setting is on. */
export async function playCelebrationSound(kind: CelebrationKind) {
  try {
    context ??= new AudioContext();
    if (context.state !== "running") await context.resume();
    const ctx = context, now = ctx.currentTime;
    const note = (frequency: number, at: number, length = 0.3, volume = 0.12) => {
      const tone = ctx.createOscillator(), gain = ctx.createGain();
      tone.type = "triangle";
      tone.frequency.value = frequency;
      gain.gain.setValueAtTime(0.001, now + at);
      gain.gain.exponentialRampToValueAtTime(volume, now + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + at + length);
      tone.connect(gain).connect(ctx.destination);
      tone.start(now + at);
      tone.stop(now + at + length);
    };
    const pop = () => {
      const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.18), ctx.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 4;
      const source = ctx.createBufferSource(), gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = 0.25;
      source.connect(gain).connect(ctx.destination);
      source.start(now);
    };
    if (kind === "paid") { note(988, 0, 0.12); note(1319, 0.09, 0.4); return; }
    if (kind === "follow-up" || kind === "lead") { note(784, 0, 0.15, 0.08); note(1047, 0.08, 0.25, 0.08); return; }
    pop();
    if (kind !== "task" && kind !== "regular-task") [523, 659, 784, 1047].forEach((frequency, i) => note(frequency, 0.08 + i * 0.1));
  } catch { /* A blocked sound never affects the work. */ }
}
