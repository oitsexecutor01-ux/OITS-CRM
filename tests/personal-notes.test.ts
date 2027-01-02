import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { GET as list, POST as create } from "../src/app/api/notes/route";
import { GET as read, PATCH as edit, DELETE as remove } from "../src/app/api/notes/[id]/route";
import { personalNoteSchema, personalNotePatchSchema } from "../src/lib/personal-notes";
import { adminPageAccessNoteId } from "../src/lib/admin-page-access";
import { attendancePoliciesNoteId } from "../src/lib/attendance-policy";
import { billingInvoicesNoteId } from "../src/lib/billing";
import { leaveRequestsNoteId } from "../src/lib/leave-requests";
import { regularTaskSavedTemplatesNoteId } from "../src/lib/regular-tasks";
import { salaryProfilesNoteId } from "../src/lib/salary";
import type { OrgNode } from "../src/lib/organization";

test("personal notes reject blank/oversized notes and client-supplied ownership", () => {
  for (const input of [{}, { title: " ", content: "\n\t" }, { content: "x", ownerId: "someone" }, { title: "x".repeat(201) }, { content: "x".repeat(20001) }, { content: "x", color: "INVALID" }]) assert.equal(personalNoteSchema.safeParse(input).success, false);
  assert(personalNoteSchema.safeParse({ content: "A personal idea" }).success);
  assert(personalNoteSchema.safeParse({ title: "Title-only note" }).success);
  const patch = personalNotePatchSchema.parse({ isPinned: true, updatedAt: "2026-12-05T10:00:00.000Z" });
  assert.equal(patch.content, undefined, "Pinning never supplies an empty default content");
});

test("personal notes stay owner-only for all roles, support CRUD/pinning and reject stale changes", async t => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const users: OrgNode[] = [
    { id: "exec", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "manager", role: "SALES_MANAGER", orgRole: "MANAGER", isActive: true },
    { id: "founder", role: "FOUNDER_ADMIN", orgRole: "FOUNDER", isActive: true },
    { id: "peer", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "junior", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec", isActive: true },
    { id: "delivery", role: "DELIVERY_STAFF", isActive: true },
  ];
  let actor = users[0], authenticated = true, clock = Date.parse("2026-12-05T10:00:00Z");
  type Note = { id: string; ownerId: string; title: string; content: string; color: string; isPinned: boolean; createdAt: Date; updatedAt: Date };
  let notes: Note[] = [];
  let nextId = 0;
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => Reflect.set(target, key, original));
  };
  type Where = { id?: string; NOT?: { id: { contains: string } }; ownerId: string; updatedAt?: Date };
  const matches = (note: Note, where: Where) => note.ownerId === where.ownerId && (!where.id || note.id === where.id) && (!where.NOT || !note.id.includes(where.NOT.id.contains)) && (!where.updatedAt || +note.updatedAt === +where.updatedAt);
  const output = (note: Note, omit?: { ownerId?: boolean }) => { if (!omit?.ownerId) return note; const { ownerId, ...rest } = note; void ownerId; return rest; };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => { throw new Error("Private notes must never inspect reporting hierarchy"); });
  stub(prisma, "$transaction", async (run: (db: typeof prisma) => unknown) => run(prisma));
  stub(prisma.personalNote, "findMany", async ({ where, omit }: { where: Where; omit?: { ownerId: boolean } }) => {
    assert.equal(where.ownerId, actor.id, "Even leadership is explicitly scoped to their own account");
    return notes.filter(note => matches(note, where)).map(note => output(note, omit));
  });
  stub(prisma.personalNote, "findFirst", async ({ where, omit }: { where: Where; omit?: { ownerId: boolean } }) => {
    const found = notes.find(note => matches(note, where)); return found ? output(found, omit) : null;
  });
  stub(prisma.personalNote, "create", async ({ data, omit }: { data: Omit<Note, "id" | "createdAt" | "updatedAt">; omit?: { ownerId: boolean } }) => {
    const note = { ...data, id: `note-${++nextId}`, createdAt: new Date(++clock), updatedAt: new Date(++clock) };
    notes.push(note); return output(note, omit);
  });
  stub(prisma.personalNote, "updateMany", async ({ where, data }: { where: Where; data: Partial<Note> }) => {
    let count = 0;
    for (const note of notes) if (matches(note, where)) { Object.assign(note, data, { updatedAt: new Date(++clock) }); count++; }
    return { count };
  });
  stub(prisma.personalNote, "deleteMany", async ({ where }: { where: Where }) => {
    const before = notes.length; notes = notes.filter(note => !matches(note, where)); return { count: before - notes.length };
  });
  async function call(handler: () => Promise<Response>) {
    const token = await signSessionToken({ sub: actor.id, role: actor.role, name: "Test", email: "test@example.invalid" });
    return workAsyncStorage.run({ route: "/api/notes" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, handler));
  }
  const request = (method: string, body: unknown) => new Request("http://localhost/api/notes", { method, body: JSON.stringify(body) });
  const context = { params: Promise.resolve({ id: "note-1" }) };
  const created = await call(() => create(request("POST", { title: "Private", content: "My ideas", color: "YELLOW", isPinned: false })));
  assert.equal(created.status, 201);
  const original = (await created.json()).note;
  assert.equal(notes[0].ownerId, "exec"); assert.equal(original.ownerId, undefined);
  for (const user of users.slice(1)) {
    actor = user;
    const response = await call(list);
    assert.equal(response.status, 200); assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual((await response.json()).notes, [], `${user.id} cannot list Executive notes`);
    assert.equal((await call(() => read(new Request("http://localhost/api/notes/note-1"), context))).status, 404);
    assert.equal((await call(() => edit(request("PATCH", { isPinned: true, updatedAt: original.updatedAt }), context))).status, 404);
    assert.equal((await call(() => remove(request("DELETE", { confirm: true, updatedAt: original.updatedAt }), context))).status, 404);
    assert.equal((await call(() => create(request("POST", { content: `${user.id} own note` })))).status, 201, "All active roles can create their own notes");
  }
  actor = users[0];
  assert.equal((await call(() => edit(request("PATCH", { ownerId: "peer", updatedAt: original.updatedAt }), context))).status, 400);
  assert.equal((await call(() => edit(request("PATCH", { title: "", content: "", updatedAt: original.updatedAt }), context))).status, 400);
  const pinned = await call(() => edit(request("PATCH", { isPinned: true, updatedAt: original.updatedAt }), context));
  assert.equal(pinned.status, 200);
  const latest = (await pinned.json()).note;
  assert.equal(latest.content, "My ideas"); assert.equal(latest.isPinned, true);
  assert.equal((await call(() => edit(request("PATCH", { content: "Stale content", updatedAt: original.updatedAt }), context))).status, 409);
  assert.equal((await call(() => remove(request("DELETE", { confirm: true, updatedAt: original.updatedAt }), context))).status, 409);
  assert.equal((await call(() => remove(request("DELETE", { confirm: true, updatedAt: latest.updatedAt }), context))).status, 200);
  assert.equal(notes.length, users.length - 1, "Deleting an own note preserves every other person's notes");
  const internalIds = [
    "daily-diary:exec", billingInvoicesNoteId("org"), leaveRequestsNoteId("org"), salaryProfilesNoteId("org"),
    attendancePoliciesNoteId("org"), regularTaskSavedTemplatesNoteId("org"), adminPageAccessNoteId("org"),
  ];
  const internal = internalIds.map(id => ({ id, ownerId: "exec", title: "Internal", content: "[]", color: "DEFAULT", isPinned: false, createdAt: new Date(clock), updatedAt: new Date(clock) }));
  notes.push(...internal, { ...internal[0], id: "own-note", title: "Mine" });
  assert.deepEqual((await (await call(list)).json()).notes.map((note: Note) => note.id), ["own-note"], "Other features' records never appear in My Notes");
  for (const { id, updatedAt } of internal) {
    const target = { params: Promise.resolve({ id }) }, version = updatedAt.toISOString();
    assert.equal((await call(() => read(new Request("http://localhost/api/notes/x"), target))).status, 404);
    assert.equal((await call(() => edit(request("PATCH", { content: "Overwritten", updatedAt: version }), target))).status, 404);
    assert.equal((await call(() => remove(request("DELETE", { confirm: true, updatedAt: version }), target))).status, 404);
  }
  assert.equal(notes.filter(note => internalIds.includes(note.id) && note.content === "[]").length, internalIds.length, "Other features' records survive");
  authenticated = false;
  assert.equal((await call(list)).status, 401);
  assert.equal((await call(() => create(request("POST", { content: "No session" })))).status, 401);
  assert.equal((await call(() => edit(request("PATCH", { content: "No session", updatedAt: latest.updatedAt }), context))).status, 401);
  assert.equal((await call(() => remove(request("DELETE", { confirm: true, updatedAt: latest.updatedAt }), context))).status, 401);
});
