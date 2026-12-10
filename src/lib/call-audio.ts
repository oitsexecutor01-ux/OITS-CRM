type AudioRef = { current: AudioContext | null };

export function ensureCallAudio(ref: AudioRef, create: () => AudioContext = () => new AudioContext()) {
  if (!ref.current || ref.current.state === "closed") ref.current = create();
  return ref.current;
}

export function releaseCallAudio(ref: AudioRef) {
  const context = ref.current;
  // Detach first so repeated cleanup cannot close or reuse this context again.
  ref.current = null;
  if (!context || context.state === "closed") return;
  try { void context.close().catch(() => {}); }
  catch { /* A browser or media SDK may have already released the context. */ }
}
