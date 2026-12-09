// Small browser-facing interface for the pinned official UMD SDK. Keeping it
// behind a loader avoids loading WebRTC code until someone accepts a call.
interface MediaTrack {
  kind: string; isMuted: boolean;
  attach(): HTMLAudioElement | HTMLVideoElement;
  detach(): (HTMLAudioElement | HTMLVideoElement)[];
}
interface MediaParticipant {
  identity: string; name?: string; isLocal: boolean;
  trackPublications: Map<string, { track?: MediaTrack }>;
}
export interface MediaRoom {
  localParticipant: MediaParticipant & {
    setMicrophoneEnabled(enabled: boolean): Promise<unknown>;
    setCameraEnabled(enabled: boolean): Promise<unknown>;
  };
  remoteParticipants: Map<string, MediaParticipant>;
  connect(url: string, token: string): Promise<void>;
  disconnect(): Promise<void>;
  startAudio(): Promise<void>;
  on(event: string, listener: () => void): MediaRoom;
}
type SDK = {
  Room: new (options: { adaptiveStream: boolean; dynacast: boolean }) => MediaRoom;
  RoomEvent: Record<string, string>;
  Track: { Kind: { Audio: string; Video: string } };
};
let pending: Promise<SDK> | undefined;
export function loadCallingSDK(): Promise<SDK> {
  if (pending) return pending;
  pending = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/livekit-client@2.26.2/dist/livekit-client.umd.min.js";
    script.async = true;
    const fail = () => { clearTimeout(timer); script.remove(); pending = undefined; reject(new Error("Unable to load calling. Check your connection and retry.")); };
    const timer = setTimeout(fail, 15000);
    script.onerror = fail;
    script.onload = () => {
      clearTimeout(timer);
      const sdk = (window as Window & { LivekitClient?: SDK }).LivekitClient;
      if (sdk?.Room) resolve(sdk); else fail();
    };
    document.head.appendChild(script);
  });
  return pending;
}
