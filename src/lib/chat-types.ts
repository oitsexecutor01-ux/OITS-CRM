import type { ChatMember } from "./chat-access";

export type ChatMessage = { id: string; channel: string; senderId: string | null; senderName: string; body: string; createdAt: string; canViewFollowUp?: boolean };
export type ChatGroup = { id: string; name: string; members: (ChatMember & { level: number; onLeave?: boolean })[] };
export type ChatDirectory = {
  groups: ChatGroup[];
  contacts: (ChatMember & { channel: string; onLeave?: boolean })[];
  summaries: { channel: string; latest: ChatMessage | null; unread: number }[];
};
