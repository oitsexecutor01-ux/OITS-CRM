import { prisma } from "./prisma";
import { ApiError } from "./api-helpers";
import { canAccessChat, type ChatMember } from "./chat-access";

export async function chatMembers(organizationId?: string) {
  return prisma.user.findMany({ where: { isActive: true, ...(organizationId ? { organizationId } : {}) }, select: {
    id: true, organizationId: true, name: true, roleTitle: true, departmentName: true, isOwner: true, role: true, orgRole: true, department: true, reportsToId: true, isActive: true,
  }, orderBy: { name: "asc" } });
}

export async function requireChatAccess(user: ChatMember, channel: string) {
  if (!canAccessChat(user, channel, await chatMembers(user.organizationId))) throw new ApiError("Chat not found or you are no longer a member.", 404);
}
