# Chat audio, video and group calls

The chat header has Audio and Video icons. An ongoing department call shows Join call. Calls keep working while navigating within the CRM. Incoming calls appear throughout the signed-in workspace with Accept/Join and Decline. The caller can end the call for everyone; other participants can leave individually. Chat history shows call type, caller, outcome and duration.

## Enable the media service

Use a LiveKit Cloud project or a self-hosted LiveKit server. Set these server environment variables (never expose the secret using NEXT_PUBLIC):

```
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your-project-api-key
LIVEKIT_API_SECRET=your-project-api-secret
```

Restart the CRM after configuring them. Without these settings, calling shows a setup error instead of pretending a call connected. No database migration is needed: reserved server call messages store call state in the existing chat table. Call state changes serialize on a PostgreSQL transaction advisory lock per conversation.

The pinned official LiveKit browser client (2.26.2) loads from jsDelivr only when joining a call. If a Content Security Policy is enabled, allow https://cdn.jsdelivr.net for scripts and the LiveKit HTTPS/WSS endpoints for connections. An internet connection is required. The server creates short-lived, room-scoped JWTs using the existing jose package and uses LiveKit's documented Twirp API to disconnect a room when a call ends.

## Ringing and notifications

Call sound and volume are available in the workspace corner and saved on the current device. A click or key press unlocks browser audio; Enable call sound is shown when needed. Incoming ringing and outgoing ringback stop after acceptance, decline, cancellation or 35 seconds without an answer. A group member who declined can still join later from the chat header while the group call remains active.

Existing Socket.IO chat invalidations speed up call discovery; a three-second authenticated polling fallback handles a missed event. Calls use ten-second heartbeats and a sixty-second presence lease to expire abandoned calls. Socket.IO does not carry media. Deployments with multiple CRM processes share state through PostgreSQL.

If PWA push is already enabled, the call sends a short-lived push to the other permitted conversation members. The service worker ignores call pushes older than the ringing window. Notification sound while the app is closed or the device is locked remains controlled by the operating system and browser; continuous background ringtone is not guaranteed. Opening a notification navigates to the conversation so the user can join if the call is still active.

## Verification before rollout

Use two signed-in browsers/accounts with access to the same conversation. Enable microphone/camera and call sound. Test personal audio, personal video and a department call with three participants. Check mute/camera controls, Join/Decline, caller cancellation, End for everyone, navigation during a call, missed-call timeout, reconnect and permissions removal. Test on the actual target mobile browsers over HTTPS. Camera/microphone capture requires HTTPS except localhost. Local tests cover authorization, tokens and call state; real media needs configured LiveKit credentials and multiple browser devices.

References: https://docs.livekit.io/reference/client-sdk-js/ , https://docs.livekit.io/frontends/reference/tokens-grants/ , https://docs.livekit.io/reference/other/roomservice-api/
