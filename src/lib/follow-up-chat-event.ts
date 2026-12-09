import { parseCall, callLabel } from "./chat-call";
import { z } from "zod";

export const FOLLOW_UP_SYSTEM_PREFIX = "system-followup-reassignment:";
const eventSchema = z.object({
  type: z.literal("FOLLOW_UP_REASSIGNED"), followUpId: z.string().min(1),
  title: z.string(), company: z.string(), from: z.string(), to: z.string(), by: z.string(),
  startsAt: z.string().datetime(), sourceStep: z.string().nullable(),
});
export type FollowUpChatEvent = z.infer<typeof eventSchema>;

// Normal-message IDs are UUIDs. The reserved server ID and null sender prevent
// people from disguising a typed message as an official reassignment notice.
export function followUpChatEvent(message: { id: string; senderId: string | null; body: string }): FollowUpChatEvent | null {
  if (message.senderId !== null || !message.id.startsWith(FOLLOW_UP_SYSTEM_PREFIX)) return null;
  try { const result = eventSchema.safeParse(JSON.parse(message.body)); return result.success ? result.data : null; }
  catch { return null; }
}

export function chatMessagePreview(message: { id: string; senderId: string | null; senderName: string; body: string }, userId?: string) {
  const call = parseCall(message);
  if (call) return callLabel(call);
  const event = followUpChatEvent(message);
  return event ? `Follow-up reassigned · ${event.company} · ${event.from} → ${event.to}`
    : `${message.senderId === userId ? "You" : message.senderName}: ${message.body}`;
}
