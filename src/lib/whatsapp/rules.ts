import { createHmac, timingSafeEqual } from "node:crypto";
import type { MessageDeliveryStatus, WhatsAppMessageType } from "@prisma/client";

const day = 24 * 60 * 60 * 1000;

export function customerWindow(lastCustomerMessageAt: Date | null, now = new Date()) {
  const closesAt = lastCustomerMessageAt ? new Date(lastCustomerMessageAt.getTime() + day) : null;
  return { open: !!lastCustomerMessageAt && lastCustomerMessageAt <= now && !!closesAt && now < closesAt, closesAt };
}

export function sendRestriction(
  conversation: { optedOut: boolean; lastCustomerMessageAt: Date | null; optInAt: Date | null; optInScope: string | null },
  type: WhatsAppMessageType,
  template: { approvalState: string; isSendable: boolean; category: string } | null,
  now = new Date(),
) {
  if (conversation.optedOut) return { status: 403, message: "This customer has opted out of WhatsApp messages." };
  const open = customerWindow(conversation.lastCustomerMessageAt, now).open;
  if (type !== "TEMPLATE") return open ? null : { status: 422, message: "The 24-hour window is closed. Choose an approved template." };
  if (!template || template.approvalState !== "APPROVED" || !template.isSendable) {
    return { status: 422, message: "Choose an approved, supported template for this connection." };
  }
  const scope = conversation.optInScope;
  if ((!open || template.category === "MARKETING") &&
      (!conversation.optInAt || conversation.optInAt > now ||
        (scope !== "ALL" && scope !== template.category))) {
    return { status: 403, message: "Record the customer's consent for this template category before sending." };
  }
  return null;
}

export function consentKeyword(text: string) {
  const word = text.trim().toUpperCase();
  if (["STOP", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"].includes(word)) return "OUT";
  if (["START", "SUBSCRIBE", "UNSTOP"].includes(word)) return "IN";
  return null;
}

export function canApplyStatus(
  current: MessageDeliveryStatus, currentAt: Date | null, incoming: MessageDeliveryStatus, incomingAt: Date,
  uncertainDelivery = false,
) {
  if (currentAt && incomingAt < currentAt) return false;
  if (incoming === "FAILED") return current === "QUEUED" || current === "SENT" || current === "FAILED";
  if (current === "FAILED") return uncertainDelivery && ["SENT", "DELIVERED", "READ"].includes(incoming);
  const order = { FAILED: -1, QUEUED: 0, SENT: 1, DELIVERED: 2, READ: 3 };
  return order[incoming] >= order[current];
}

function constantEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function webhookChallenge(url: string, expected: string | undefined) {
  const params = new URL(url).searchParams;
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  return params.get("hub.mode") === "subscribe" && expected && token && challenge &&
    constantEqual(token, expected) ? challenge : null;
}

export function verifyWebhookSignature(body: Uint8Array, signature: string | null, secret: string | undefined) {
  return !!secret && !!signature && /^sha256=[0-9a-f]{64}$/.test(signature) &&
    constantEqual(signature, `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
}
