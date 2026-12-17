import { inboxRoute } from "@/lib/whatsapp/context";

export const POST = inboxRoute(async () => Response.json({
  error: "Send through the WhatsApp Shared Inbox to apply customer consent and message-window checks.",
  inbox: "/whatsapp",
}, { status: 410 }));
