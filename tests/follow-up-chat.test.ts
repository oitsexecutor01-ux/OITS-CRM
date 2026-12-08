import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { notifyFollowUpReassignment, chatFollowUpAccess } from "../src/lib/follow-up-chat-server";
import { followUpChatEvent, chatMessagePreview, FOLLOW_UP_SYSTEM_PREFIX } from "../src/lib/follow-up-chat-event";
import type { ChatMember } from "../src/lib/chat-access";

const members: ChatMember[] = [
  { id: "founder", name: "Founder", role: "FOUNDER_ADMIN", orgRole: "FOUNDER", department: null, reportsToId: null, isActive: true },
  { id: "manager", name: "Manager", role: "SALES_MANAGER", orgRole: "MANAGER", department: "MARKETING", reportsToId: "founder", isActive: true },
  { id: "from", name: "Executive 1", role: "SALES_STAFF", orgRole: "EXECUTIVE", department: null, reportsToId: "manager", isActive: true },
  { id: "to", name: "Executive 2", role: "SALES_STAFF", orgRole: "EXECUTIVE", department: null, reportsToId: "manager", isActive: true },
  { id: "accounts", name: "Accounts", role: "SALES_STAFF", orgRole: "EXECUTIVE", department: "ACCOUNTS", reportsToId: "founder", isActive: true },
];

test("system notices use the receiving/inherited department, deduplicate retries and restrict follow-up links", async t => {
  const messages: { id: string; channel: string; senderId: null; senderName: string; body: string }[] = [];
  const stub = (target: object, key: string, replacement: unknown) => {
    const before = Reflect.get(target, key); Reflect.set(target, key, replacement); t.after(() => Reflect.set(target, key, before));
  };
  stub(prisma.user, "findMany", async () => members);
  stub(prisma.company, "findUnique", async () => ({ name: "Customer" }));
  stub(prisma.chatMessage, "createMany", async ({ data, skipDuplicates }: { data: typeof messages; skipDuplicates: boolean }) => {
    assert(skipDuplicates);
    const newMessages = data.filter(message => !messages.some(saved => saved.id === message.id));
    messages.push(...newMessages); return { count: newMessages.length };
  });
  stub(prisma.followUp, "findMany", async ({ where }: { where: { id: { in: string[] }; AND: { assignedToId?: { in: string[] } }[] } }) => {
    const ids = where.AND[0].assignedToId?.in;
    return where.id.in.includes("follow-up") && (!ids || ids.includes("to")) ? [{ id: "follow-up" }] : [];
  });
  const input = { id: "follow-up", title: "Proposal discussion", companyId: "company", fromId: "from", toId: "to", actorName: "Founder",
    startsAt: new Date("2026-12-10T04:30:00Z"), version: new Date("2026-12-08T10:00:00Z"), sourceStep: "CLIENTS" };
  await notifyFollowUpReassignment(prisma, input);
  await notifyFollowUpReassignment(prisma, input);
  assert.equal(messages.length, 1);
  assert.equal(messages[0].channel, "department:MARKETING");
  assert.equal(messages[0].senderId, null);
  assert.equal(followUpChatEvent(messages[0])?.by, "Founder");
  assert.equal(followUpChatEvent(messages[0])?.from, "Executive 1");
  assert.match(chatMessagePreview(messages[0]), /Follow-up reassigned · Customer/);
  assert.equal((await chatFollowUpAccess(members[3], messages))[0].canViewFollowUp, true);
  assert.equal((await chatFollowUpAccess(members[0], messages))[0].canViewFollowUp, true);
  assert.equal((await chatFollowUpAccess(members[2], messages))[0].canViewFollowUp, false, "Group membership does not grant access to the follow-up");
  await notifyFollowUpReassignment(prisma, { ...input, fromId: "to" });
  assert.equal(messages.length, 1, "An unchanged assignee sends no notice");
  await notifyFollowUpReassignment(prisma, { ...input, toId: "accounts" });
  assert.equal(messages[1].channel, "department:ACCOUNTS", "Cross-department transfer goes only to the receiving group");
});

test("typed JSON, deleted senders and malformed events cannot impersonate trusted system cards", () => {
  const body = JSON.stringify({ type: "FOLLOW_UP_REASSIGNED", followUpId: "work", title: "Follow-up", company: "Company", from: "A", to: "B", by: "Manager", startsAt: "2026-12-09T04:30:00.000Z", sourceStep: "DATA" });
  const genuine = { id: `${FOLLOW_UP_SYSTEM_PREFIX}work:version`, senderId: null, senderName: "OITS System", body };
  assert(followUpChatEvent(genuine));
  assert.equal(followUpChatEvent({ ...genuine, senderId: "staff" }), null);
  assert.equal(followUpChatEvent({ ...genuine, id: "00000000-0000-4000-8000-000000000001" }), null);
  assert.equal(followUpChatEvent({ ...genuine, body: "broken json" }), null);
  assert.equal(followUpChatEvent({ ...genuine, body: JSON.stringify({ type: "FOLLOW_UP_REASSIGNED" }) }), null);
});
