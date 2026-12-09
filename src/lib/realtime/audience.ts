import { isLeadership, type OrgNode } from "../organization";
import { canAccessChat, type ChatMember } from "../chat-access";

export function realtimeAudience(ownerIds: readonly string[], members: OrgNode[]) {
  const visible = new Set<string>();
  const byId = new Map(members.map(member => [member.id, member]));
  for (const id of ownerIds) {
    const visited = new Set<string>();
    let current = byId.get(id);
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      if (current.isActive) visible.add(current.id);
      current = current.reportsToId ? byId.get(current.reportsToId) : undefined;
    }
  }
  for (const member of members) if (member.isActive && isLeadership(member)) visible.add(member.id);
  return [...visible];
}

export function chatAudience(channel: string, members: ChatMember[]) {
  return members.filter(member => member.isActive && canAccessChat(member, channel, members)).map(member => member.id);
}

const ownerKeys = new Set(["userId", "authorId", "assigneeId", "assignedToId", "assignedStaffId", "createdById", "ownerId", "sheetOwnerId", "staffId", "deliveryOwnerId", "importedById", "recordedById", "convertedById"]);
export function responseOwners(value: unknown, result = new Set<string>(), depth = 0): Set<string> {
  if (!value || typeof value !== "object" || depth > 8) return result;
  if (Array.isArray(value)) { for (const item of value) responseOwners(item, result, depth + 1); return result; }
  for (const [key, item] of Object.entries(value)) {
    if (ownerKeys.has(key) && typeof item === "string") result.add(item);
    else if (item && typeof item === "object") responseOwners(item, result, depth + 1);
  }
  return result;
}
