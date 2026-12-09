import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { dailyLogAuthorScope } from "@/lib/org-access";
import { chatMembers } from "@/lib/chat-server";
import { chatGroups, chatContacts, directChatChannel } from "@/lib/chat-access";
import { canReviewDailyLog } from "@/lib/daily-logs";
import { handleApiError } from "@/lib/api-helpers";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const [authors, members] = await Promise.all([dailyLogAuthorScope(user), chatMembers(user.organizationId)]);
    const channels = [...chatGroups(user, members).map(group => group.id), ...chatContacts(user, members).map(member => directChatChannel(user.id, member.id))];
    const reads = await prisma.chatRead.findMany({ where: { userId: user.id, channel: { in: channels } } });
    const readAt = new Map(reads.map(read => [read.channel, read.readAt]));
    const [tasks, logs, reminders, chat] = await Promise.all([
      prisma.staffTask.count({ where: { assigneeId: user.id, status: { not: "COMPLETED" } } }),
      prisma.dailyLog.count({ where: { author: { AND: [authors, { id: { in: members.filter(member => canReviewDailyLog(user, member)).map(member => member.id) } }] }, status: "PENDING_APPROVAL" } }),
      prisma.reminder.count({ where: { userId: user.id, status: "DELIVERED" } }),
      channels.length ? prisma.chatMessage.count({ where: { AND: [{ OR: [{ senderId: null }, { senderId: { not: user.id } }] }],
        OR: channels.map(channel => ({ channel, createdAt: { gt: readAt.get(channel) || new Date(0) } })),
      } }) : Promise.resolve(0),
    ]);
    return NextResponse.json({ items: [
      { href: "/group-chat", label: "Unread chat messages", count: chat },
      { href: "/tasks", label: "Your active tasks", count: tasks },
      { href: "/daily-logs", label: "Logs awaiting your review", count: logs },
      { href: "/reminders", label: "Due reminders", count: reminders },
    ] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
