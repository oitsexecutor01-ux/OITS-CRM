import "./helpers/next-request-context";
import { leaveNoteReader } from "./helpers/leave-requests";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { OrgRole, UserRole } from "@prisma/client";
import { DELETE } from "../src/app/api/users/[id]/route";
import { GET } from "../src/app/api/users/route";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { prisma } from "../src/lib/prisma";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("Founder can remove unused and linked accounts while preserving CRM records and blocking archived sessions", async (t) => {
  const founder = { id: "founder", name: "Founder", email: "founder@example.invalid", role: "FOUNDER_ADMIN" as UserRole, orgRole: "FOUNDER" as OrgRole, isActive: true };
  const clean = { ...founder, id: "unused", role: "SALES_STAFF" as UserRole };
  const linked = { ...clean, id: "linked" };
  let actor = founder;
  const records = new Map([
    [clean.id, { user: clean, archivedAt: null as Date | null, _count: { dailyLogs: 0 }, assignedSheet: null }],
    [linked.id, { user: linked, archivedAt: null as Date | null, _count: { dailyLogs: 1 }, assignedSheet: null }],
  ]);
  const originals = { findUnique: prisma.user.findUnique, findMany: prisma.user.findMany, leaveNote: prisma.personalNote.findUnique, transaction: prisma.$transaction };
  t.after(() => {
    Reflect.set(prisma.user, "findUnique", originals.findUnique);
    Reflect.set(prisma.user, "findMany", originals.findMany);
    Reflect.set(prisma.personalNote, "findUnique", originals.leaveNote);
    Reflect.set(prisma, "$transaction", originals.transaction);
  });
  Reflect.set(prisma.user, "findUnique", async () => actor);
  Reflect.set(prisma.personalNote, "findUnique", leaveNoteReader(undefined));
  Reflect.set(prisma.user, "findMany", async ({ where }: { where: { archivedAt: null } }) => {
    assert.equal(where.archivedAt, null);
    return [...records.values()].filter(record => !record.archivedAt).map(record => record.user);
  });
  const tx = {
    $queryRaw: async () => [],
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => records.get(where.id),
      delete: async ({ where }: { where: { id: string } }) => {
        assert.equal(records.get(where.id)?._count.dailyLogs, 0);
        records.delete(where.id);
      },
      update: async ({ where, data }: { where: { id: string }; data: { isActive: boolean; archivedAt: Date } }) => {
        const record = records.get(where.id);
        assert(record);
        record.archivedAt = data.archivedAt;
        record.user.isActive = data.isActive;
      },
    },
  };
  Reflect.set(prisma, "$transaction", async (run: (client: typeof tx) => Promise<unknown>) => run(tx));
  const call = async (handler: () => Promise<Response>): Promise<Response> => {
    const token = await signSessionToken({ ...actor, sub: actor.id });
    return workAsyncStorage.run({ route: "/api/users" }, () =>
      workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: {
        get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      } }, handler));
  };
  const remove = (id: string) => call(() => DELETE(new Request(`http://localhost/api/users/${id}`, { method: "DELETE" }), {
    params: Promise.resolve({ id }),
  }));

  actor = clean;
  assert.equal((await remove(linked.id)).status, 403);
  actor = founder;
  assert.equal((await remove(founder.id)).status, 400);
  assert.deepEqual(await (await remove(clean.id)).json(), { ok: true, archived: false });
  assert.equal(records.has(clean.id), false);
  assert.deepEqual(await (await remove(linked.id)).json(), { ok: true, archived: true });
  assert.equal(records.get(linked.id)?._count.dailyLogs, 1);
  assert.equal(linked.isActive, false);
  assert.deepEqual(await (await remove(linked.id)).json(), { ok: true, archived: true });
  assert.deepEqual(await (await call(GET)).json(), { users: [] });
  actor = linked;
  assert.equal((await call(GET)).status, 401);
});
