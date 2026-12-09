import { SignJWT } from "jose";
import { ApiError } from "./api-helpers";

export function callingConfig() {
  const url = process.env.LIVEKIT_URL, key = process.env.LIVEKIT_API_KEY, secret = process.env.LIVEKIT_API_SECRET;
  if (!url || !key || !secret) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "wss:" && !(parsed.protocol === "ws:" && ["localhost", "127.0.0.1"].includes(parsed.hostname))) return null;
    return { url, key, secret };
  } catch { return null; }
}
export const callRoomName = (id: string) => id.replace(":", "-");
export async function callToken(id: string, user: { id: string; name: string }) {
  const config = callingConfig();
  if (!config) throw new ApiError("Calling is not configured.", 503);
  return new SignJWT({ name: user.name, video: { roomJoin: true, room: callRoomName(id), canPublish: true, canSubscribe: true, canPublishData: false } })
    .setProtectedHeader({ alg: "HS256" }).setIssuer(config.key).setSubject(user.id).setIssuedAt().setNotBefore(Math.floor(Date.now() / 1000) - 5).setExpirationTime("2m")
    .sign(new TextEncoder().encode(config.secret));
}
export async function endMediaRoom(id: string) {
  const config = callingConfig();
  if (!config) return;
  const token = await new SignJWT({ video: { roomCreate: true } }).setProtectedHeader({ alg: "HS256" }).setIssuer(config.key).setIssuedAt().setExpirationTime("30s").sign(new TextEncoder().encode(config.secret));
  const url = new URL(config.url); url.protocol = url.protocol === "wss:" ? "https:" : "http:";
  const response = await fetch(new URL("/twirp/livekit.RoomService/DeleteRoom", url), { method: "POST", signal: AbortSignal.timeout(5000), headers: { authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ room: callRoomName(id) }) });
  if (!response.ok && response.status !== 404) throw new Error("Unable to close media room.");
}
