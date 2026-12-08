import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { PATCH } from "../src/app/api/follow-ups/[id]/route";
import { followUpChatEvent } from "../src/lib/follow-up-chat-event";
import { GET } from "../src/app/api/follow-ups/route";
import type { OrgNode } from "../src/lib/organization";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("reschedule transfers follow-up and active reminders downwards and updates reporting visibility", async t => {
  const users: (OrgNode & { name: string })[] = [
    { id: "manager", name: "Manager", role: "SALES_MANAGER", orgRole: "MANAGER", isActive: true },
    { id: "exec1", name: "Executive 1", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "exec2", name: "Executive 2", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "ae1", name: "Assistant 1", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec1", isActive: true },
    { id: "ae2", name: "Assistant 2", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec2", isActive: true },
    { id: "inactive", name: "Inactive", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec1", isActive: false },
  ];
  let actor = users[1];
  let record = { id: "follow-up", title: "Client follow-up", companyId: "company", company: { id: "company", name: "Customer" }, enquiryId: null,
    assignedToId: "exec1", createdById: "exec1", dueAt: new Date("2026-12-09T04:30:00Z"), endsAt: new Date("2026-12-09T05:30:00Z"),
    updatedAt: new Date("2026-12-08T10:00:00Z"), status: "PENDING", reminderMinutesBefore: 5,
    workflowStep: "CLIENTS", workflowOriginStep: "CLIENTS", expectedClosingDate: "2026-12-31" };
  const reminders = [{ followUpId: record.id, userId: "exec1", status: "PENDING", remindAt: record.dueAt }];
  const sentMessages: { id: string; channel: string; body: string; senderId: null; senderName: string }[] = [];
  let failChat = false;
  const stub = (target: object, key: string, replacement: unknown) => {
    const before = Reflect.get(target, key); Reflect.set(target, key, replacement); t.after(() => Reflect.set(target, key, before));
  };
  type ScopeWhere = { AND: { assignedToId?: { in: string[] } }[]; assignedToId?: string; updatedAt?: Date };
  const visible = (where: ScopeWhere) => !where.AND[0].assignedToId || where.AND[0].assignedToId.in.includes(record.assignedToId);
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users.map(user => ({ ...user, department: "MARKETING" })));
  stub(prisma, "$transaction", async (run: (tx: typeof prisma) => unknown) => {
    const previous = record, oldReminders = reminders.map(reminder => ({ ...reminder })), oldMessages = [...sentMessages];
    try { return await run(prisma); } catch (error) {
      record = previous; reminders.splice(0, reminders.length, ...oldReminders); sentMessages.splice(0, sentMessages.length, ...oldMessages); throw error;
    }
  });
  stub(prisma.company, "findUnique", async () => record.company);
  stub(prisma.chatMessage, "createMany", async ({ data }: { data: typeof sentMessages }) => {
    if (failChat) throw new Error("Chat write failed");
    const added = data.filter(message => !sentMessages.some(existing => existing.id === message.id));
    sentMessages.push(...added); return { count: added.length };
  });
  stub(prisma.followUp, "findUnique", async ({ where }: { where: ScopeWhere }) => visible(where) ? record : null);
  stub(prisma.followUp, "findMany", async ({ where }: { where: ScopeWhere }) => visible(where) ? [{ ...record, assignedTo: users.find(user => user.id === record.assignedToId) }] : []);
  stub(prisma.followUp, "update", async ({ where, data }: { where: ScopeWhere; data: Partial<typeof record> }) => {
    assert.equal(where.assignedToId, record.assignedToId);
    assert.equal(where.updatedAt?.getTime(), record.updatedAt.getTime(), "Version is guarded at the database write");
    record = { ...record, ...data, updatedAt: new Date(record.updatedAt.getTime() + 1) }; return record;
  });
  stub(prisma.reminder, "updateMany", async ({ where, data }: { where: { followUpId: string; status: { in: string[] } }; data: Partial<typeof reminders[number]> }) => {
    let count = 0;
    for (const reminder of reminders) if (reminder.followUpId === where.followUpId && where.status.in.includes(reminder.status)) { Object.assign(reminder, data); count++; }
    return { count };
  });
  stub(prisma.reminder, "create", async () => { assert.fail("An existing active reminder must be moved without duplication"); });
  stub(prisma.activity, "create", async () => ({}));
  async function call(handler: () => Promise<Response>) {
    const token = await signSessionToken({ sub: actor.id, role: actor.role, name: actor.name, email: "test@example.invalid" });
    return workAsyncStorage.run({ route: "/api/follow-ups" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, handler));
  }
  const reschedule = (assignedToId: string, extra = {}) => call(() => PATCH(new Request("http://localhost/api/follow-ups/follow-up", {
    method: "PATCH", body: JSON.stringify({ action: "RESCHEDULE", newDueAt: "2026-12-10T12:00", reminderMinutesBefore: 15, version: record.updatedAt.toISOString(), assignedToId, ...extra }),
  }), { params: Promise.resolve({ id: record.id }) }));
  for (const target of ["manager", "ae2", "inactive", "missing"]) assert.equal((await reschedule(target)).status, 403, `${target}: cannot assign outside active downward reporting chain`);
  assert.equal((await reschedule("ae1", { version: "2026-12-01T00:00:00.000Z" })).status, 409);
  assert.equal(sentMessages.length, 0, "Failed/forbidden reassignments never post a notice");
  assert.equal((await reschedule("ae1")).status, 200);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0].channel, "department:MARKETING");
  assert.equal(followUpChatEvent(sentMessages[0])?.to, "Assistant 1");
  assert.equal(record.assignedToId, "ae1");
  assert.equal(record.dueAt.toISOString(), "2026-12-10T06:30:00.000Z");
  assert.equal(record.endsAt.toISOString(), "2026-12-10T07:30:00.000Z");
  assert.equal(record.expectedClosingDate, "2026-12-31");
  assert.equal(record.workflowOriginStep, "CLIENTS");
  assert.equal(reminders[0].userId, "ae1");
  assert.equal(reminders[0].remindAt.toISOString(), "2026-12-10T06:15:00.000Z");
  actor = users[0];
  failChat = true;
  const originalLog = console.error; console.error = () => {};
  try { assert.equal((await reschedule("ae2")).status, 500); } finally { console.error = originalLog; }
  assert.equal(record.assignedToId, "ae1", "Chat failure rolls back the reassignment");
  assert.equal(reminders[0].userId, "ae1");
  assert.equal(sentMessages.length, 1);
  failChat = false;
  assert.equal((await reschedule("ae2")).status, 200, "Manager can transfer into another lower reporting branch");
  assert.equal(reminders[0].userId, "ae2");
  assert.equal(sentMessages.length, 2);
  assert.equal((await reschedule("ae2")).status, 200);
  assert.equal(sentMessages.length, 2, "Time-only reschedules do not post reassignment notices");
  const list = () => call(() => GET(new Request("http://localhost/api/follow-ups?view=ALL")));
  actor = users[4]; assert.equal((await (await list()).json()).followUps.length, 1, "Receiving staff sees the reassigned follow-up");
  actor = users[3]; assert.equal((await (await list()).json()).followUps.length, 0, "Previous assignee loses access after transfer");
  actor = users[1]; assert.equal((await (await list()).json()).followUps.length, 0, "Old creator cannot see a follow-up moved outside their reporting branch");
  actor = users[0]; assert.equal((await (await list()).json()).followUps.length, 1, "Reporting superior retains access");
  actor = users[4];
  assert.equal((await reschedule("ae1")).status, 200, "Receiving staff may use Reschedule to hand off to a same-level department peer");
  assert.equal(record.assignedToId, "ae1");
  assert.equal(reminders[0].userId, "ae1");
  assert.equal(sentMessages.length, 3);
  assert.equal(followUpChatEvent(sentMessages.at(-1)!)?.by, "Assistant 2");

});
