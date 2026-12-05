import { prisma } from "./prisma";
import { ApiError } from "./api-helpers";
import { canAccessChat, type ChatMember } from "./chat-access";

export async function chatMembers() {
  return prisma.user.findMany({ where: { isActive: true }, select: {
    id: true, name: true, role: true, orgRole: true, department: true, reportsToId: true, isActive: true,
  }, orderBy: { name: "asc" } });
}

export async function requireChatAccess(user: ChatMember, channel: string) {
  if (!canAccessChat(user, channel, await chatMembers())) throw new ApiError("Chat not found or you are no longer a member.", 404);
}
