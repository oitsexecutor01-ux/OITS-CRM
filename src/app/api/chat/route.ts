import { NextResponse } from "next/server";
import { Prisma, type ChatMessage } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { chatContacts, chatGroups, directChatChannel } from "@/lib/chat-access";
import { chatMembers } from "@/lib/chat-server";
import { getOnLeaveUserIds } from "@/lib/leave-requests-server";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const [members, onLeaveIds] = await Promise.all([
      chatMembers(user.organizationId),
      getOnLeaveUserIds(user.organizationId),
    ]);
    const groups = chatGroups(user, members).map(group => ({
      ...group,
      members: group.members.map(member => ({ ...member, onLeave: onLeaveIds.has(member.id) })),
    }));
    const contacts = chatContacts(user, members).map(member => ({
      ...member,
      channel: directChatChannel(user.id, member.id),
      onLeave: onLeaveIds.has(member.id),
    }));
    const channels = [...groups.map(group => group.id), ...contacts.map(contact => contact.channel)];
    const reads = await prisma.chatRead.findMany({ where: { userId: user.id, channel: { in: channels } } });
    const [latest, unread] = await Promise.all([
      channels.length ? prisma.$queryRaw<ChatMessage[]>`SELECT DISTINCT ON ("channel") * FROM "ChatMessage"
        WHERE "organizationId" = ${user.organizationId} AND "channel" IN (${Prisma.join(channels)}) ORDER BY "channel", "createdAt" DESC, "id" DESC` : Promise.resolve([] as ChatMessage[]),
      prisma.chatMessage.groupBy({ by: ["channel"], where: {
        organizationId: user.organizationId,
        AND: [{ OR: [{ senderId: null }, { senderId: { not: user.id } }] }],
        OR: channels.map(channel => ({ channel, createdAt: { gt: reads.find(read => read.channel === channel)?.readAt ?? new Date(0) } })),
      }, _count: { _all: true } }),
    ]);
    return NextResponse.json({ groups, contacts, summaries: channels.map(channel => ({
      channel, latest: latest.find(message => message.channel === channel) ?? null,
      unread: unread.find(count => count.channel === channel)?._count._all ?? 0,
    })) });
  } catch (error) { return handleApiError(error); }
}
