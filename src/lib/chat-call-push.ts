import { prisma } from "./prisma";
import { chatMembers } from "./chat-server";
import { chatAudience } from "./realtime/audience";
import { configureWebPush, sendDevicePush } from "./web-push";
import type { ChatCall } from "./chat-call";
export async function notifyCallDevices(call: ChatCall) {
  if (!configureWebPush()) return;
  const ids = chatAudience(call.channel, await chatMembers()).filter(id => id !== call.callerId);
  const subscriptions = await prisma.pushSubscription.findMany({ where: { userId: { in: ids } } });
  const payload = JSON.stringify({ title: `Incoming ${call.mode} call`, body: `${call.callerName} is calling`, tag: call.id, url: `/group-chat?${new URLSearchParams({ channel: call.channel })}`, expiresAt: call.createdAt + 35000 });
  await Promise.allSettled(subscriptions.map(subscription => sendDevicePush(subscription, payload, 35)));
}
