import { withRealtime } from "@/lib/realtime/publish";
import { z } from "zod";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { requireChatAccess } from "@/lib/chat-server";

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const { channel, messageId } = z.object({ channel: z.string().min(1).max(300), messageId: z.string().min(1).max(100) }).strict().parse(await request.json());
    await requireChatAccess(user, channel);
    const message = await prisma.chatMessage.findFirst({ where: { id: messageId, channel, organizationId: user.organizationId } });
    if (!message) throw new ApiError("Message not found.", 404);
    // Concurrent browser tabs must never move the read marker backwards.
    await prisma.$executeRaw`INSERT INTO "ChatRead" ("userId", "channel", "readAt", "organizationId") VALUES (${user.id}, ${channel}, ${message.createdAt}, ${user.organizationId})
      ON CONFLICT ("userId", "channel") DO UPDATE SET "readAt" = GREATEST("ChatRead"."readAt", EXCLUDED."readAt")`;
    return NextResponse.json({ read: true });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("chat", POSTHandler);
