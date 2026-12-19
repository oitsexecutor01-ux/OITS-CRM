import { callEnded, parseCall } from "./chat-call";
import type { ChatCall } from "./chat-call";
import type { Prisma } from "@prisma/client";
import { planLimits, type LimitedPlan } from "./subscription-limits";

export async function callMinutesExhausted(tx: Prisma.TransactionClient, organizationId: string, plan: LimitedPlan, mode: ChatCall["mode"], now: number) {
  const ist = 330 * 60_000;
  const date = new Date(now + ist);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) - ist;
  // Include calls spanning midnight. The monthly boundary applies to connected time.
  const rows = await tx.chatMessage.findMany({
    where: { organizationId, id: { startsWith: "system-call:" }, senderId: null },
    select: { id: true, senderId: true, body: true },
  });
  let used = 0;
  for (const row of rows) {
    const call = parseCall(row);
    if (!call?.answeredAt || call.mode !== mode || !call.channel.startsWith("personal:")) continue;
    const lastSeen = Math.max(call.answeredAt, ...Object.values(call.participants));
    const end = call.endedAt ?? (callEnded(call, now) ? lastSeen : now);
    used += Math.max(0, Math.min(end, now) - Math.max(start, call.answeredAt));
  }
  return used >= planLimits[plan][mode] * 60_000;
}
