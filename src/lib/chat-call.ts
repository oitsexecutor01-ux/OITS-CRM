import { z } from "zod";
export const CALL_PREFIX = "system-call:";
export const RING_MS = 35000;
export const LEASE_MS = 60000;
export const callSchema = z.object({
  type: z.literal("CHAT_CALL"), id: z.string(), channel: z.string(), mode: z.enum(["audio", "video"]),
  callerId: z.string(), callerName: z.string(), createdAt: z.number(), answeredAt: z.number().nullable(),
  endedAt: z.number().nullable(), reason: z.string().nullable(),
  participants: z.record(z.string(), z.number()), declined: z.array(z.string()),
});
export type ChatCall = z.infer<typeof callSchema>;
export function parseCall(message: { id: string; senderId: string | null; body: string }): ChatCall | null {
  if (!message.id.startsWith(CALL_PREFIX) || message.senderId !== null) return null;
  try { const parsed = callSchema.safeParse(JSON.parse(message.body)); return parsed.success && parsed.data.id === message.id ? parsed.data : null; } catch { return null; }
}
export function callEnded(call: ChatCall, now = Date.now()) {
  return !!call.endedAt || (!call.answeredAt && now - call.createdAt > RING_MS) ||
    (now - Math.max(call.createdAt, ...Object.values(call.participants)) > LEASE_MS);
}
export function callLabel(call: ChatCall) {
  const kind = `${call.channel.startsWith("department:") ? "Group " : ""}${call.mode} call`;
  if (!callEnded(call)) return `${kind} · ${call.answeredAt ? "In progress" : "Ringing"}`;
  return `${kind} · ${call.reason === "declined" ? "Declined" : !call.answeredAt ? "Missed / unanswered" : `Ended · ${Math.max(0, Math.round(((call.endedAt || Math.max(...Object.values(call.participants), call.createdAt)) - call.answeredAt) / 1000))} seconds`}`;
}
