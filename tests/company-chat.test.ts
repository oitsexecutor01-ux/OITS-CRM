import "./helpers/next-request-context";
import { leaveNoteReader } from "./helpers/leave-requests";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";
import { canAccessChat, chatContacts, chatDepartment, chatGroups, directChatChannel, type ChatMember } from "../src/lib/chat-access";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { GET as directory } from "../src/app/api/chat/route";
import { GET as history, POST as send } from "../src/app/api/chat/messages/route";

const owner: ChatMember = { id: "owner-b", organizationId: "company-b", name: "Owner B", role: "FOUNDER_ADMIN", orgRole: "FOUNDER", roleTitle: "Owner", isOwner: true, department: null, reportsToId: null, isActive: true };
const editor: ChatMember = { id: "editor-b", organizationId: "company-b", name: "Editor B", role: "SALES_STAFF", orgRole: "EXECUTIVE", roleTitle: "Creative Head", department: null, departmentName: "Editing", reportsToId: owner.id, isActive: true };
const foreign: ChatMember = { ...owner, id: "owner-a", organizationId: "company-a", name: "Owner A", departmentName: "Other Department" };
const foreignEditor: ChatMember = { ...editor, id: "editor-a", organizationId: "company-a", reportsToId: foreign.id };
const members = [foreign, foreignEditor, owner, editor, { ...editor, id: "inactive-b", departmentName: "Retired", isActive: false }];

test("new companies show only their current departments and never the legacy defaults or foreign members", () => {
  const groups = chatGroups(owner, members);
  assert.deepEqual(groups.map(group => group.name), ["Editing Department"]);
  assert.deepEqual(groups[0].members.map(member => member.id), [owner.id, editor.id]);
  assert.deepEqual(chatGroups(owner, [owner]), [], "An empty new company has no default groups");
  assert.deepEqual(chatContacts(owner, members).map(member => member.id), [editor.id]);
  assert.equal(canAccessChat(owner, "department:MARKETING", members), false);
  assert.equal(canAccessChat(owner, "department:Other Department", members), false);
  assert.equal(canAccessChat(owner, directChatChannel(owner.id, foreign.id), members), false);
  assert.equal(chatDepartment({ ...editor, departmentName: null, reportsToId: foreign.id }, members), null, "A foreign reporting person cannot supply a department");
  assert.equal(chatGroups(owner, members).some(group => group.id === "department:Retired"), false);
});

test("chat directory, history and sends enforce the company even when another company uses the same channel name", async t => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const actor = { ...owner, email: "owner-b@example.invalid", archivedAt: null, permissions: [] };
  const stub = (target: object, key: string, replacement: unknown) => { const original = Reflect.get(target, key); Reflect.set(target, key, replacement); t.after(() => Reflect.set(target, key, original)); };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async ({ where }: { where: { organizationId: string } }) => { assert.equal(where.organizationId, owner.organizationId); return members; });
  stub(prisma.chatRead, "findMany", async () => []);
  stub(prisma.personalNote, "findUnique", leaveNoteReader(owner.organizationId));
  stub(prisma, "$queryRaw", async (strings: TemplateStringsArray, ...values: unknown[]) => { assert(strings.join("").includes('"organizationId"')); assert(values.includes(owner.organizationId)); return []; });
  stub(prisma.chatMessage, "groupBy", async ({ where }: { where: { organizationId: string } }) => { assert.equal(where.organizationId, owner.organizationId); return []; });
  stub(prisma.chatMessage, "findFirst", async ({ where }: { where: { organizationId: string; id: string } }) => { assert.equal(where.organizationId, owner.organizationId); return where.id === "foreign-message" ? null : { id: where.id }; });
  stub(prisma.chatMessage, "findUnique", async ({ where }: { where: { organizationId: string } }) => { assert.equal(where.organizationId, owner.organizationId); return null; });
  stub(prisma.chatMessage, "findMany", async ({ where }: { where: { organizationId: string } }) => { assert.equal(where.organizationId, owner.organizationId); return []; });
  stub(prisma.chatMessage, "create", async ({ data }: { data: { organizationId: string } }) => { assert.equal(data.organizationId, owner.organizationId); return data; });
  const token = await signSessionToken({ sub: owner.id, name: owner.name, email: actor.email, role: owner.role });
  async function call(handler: (request: Request) => Promise<Response>, path: string, body?: object) {
    return workAsyncStorage.run({ route: path }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => handler(new Request(`http://localhost${path}`, { method: body ? "POST" : "GET", ...(body ? { body: JSON.stringify(body) } : {}) }))));
  }
  const result = await call(() => directory(), "/api/chat");
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.deepEqual(data.groups.map((group: { id: string }) => group.id), ["department:Editing"]);
  assert.deepEqual(data.contacts.map((person: { id: string }) => person.id), [editor.id]);
  assert.equal((await call(history, "/api/chat/messages?channel=department:MARKETING")).status, 404);
  assert.equal((await call(history, "/api/chat/messages?channel=department:Editing&before=foreign-message")).status, 404);
  assert.equal((await call(history, "/api/chat/messages?channel=department:Editing")).status, 200);
  assert.equal((await call(send, "/api/chat/messages", { id: "11111111-1111-4111-8111-111111111111", channel: "department:Other Department", body: "Forbidden" })).status, 404);
  assert.equal((await call(send, "/api/chat/messages", { id: "22222222-2222-4222-8222-222222222222", channel: "department:Editing", body: "Hello own company" })).status, 201);
});
