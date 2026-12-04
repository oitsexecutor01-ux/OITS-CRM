import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { OrgRole } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { appointmentAssignees } from "../src/lib/appointment-assignment";
import { crmReadScopes } from "../src/lib/org-access";
import { POST } from "../src/app/api/appointments/[id]/reassign/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
type Row = Record<string, unknown>;
const person = (id: string, orgRole: OrgRole, reportsToId: string | null) => ({
  id, name: id, email: `${id}@example.invalid`, role: "SALES_STAFF" as const, orgRole, reportsToId,
  isActive: true, archivedAt: null,
});
const members = [person("founder", "FOUNDER", null), person("manager", "MANAGER", "founder"),
  person("executive", "EXECUTIVE", "manager"), person("other", "EXECUTIVE", "manager"),
  person("ae1", "ASSISTANT_EXECUTIVE", "executive"), person("ae2", "ASSISTANT_EXECUTIVE", "executive"),
  person("outside", "ASSISTANT_EXECUTIVE", "other"),
  { ...person("inactive", "ASSISTANT_EXECUTIVE", "executive"), isActive: false }];

test("appointment delegation excludes peers, superiors, inactive members and other teams", () => {
  assert.deepEqual(appointmentAssignees(members[2], "ae2", members).map(row => row.id), ["ae1"]);
  assert.deepEqual(appointmentAssignees(members[3], "ae2", members), []);
  assert.deepEqual(appointmentAssignees(members[4], "ae2", members), []);
  assert.deepEqual(appointmentAssignees(members[2], "executive", members).map(row => row.id), ["ae1", "ae2"]);
  assert(appointmentAssignees(members[0], "ae2", members).some(row => row.id === "ae1"));
});

test("reassignment moves appointment and reminders; rejects invalid targets, stale requests and unrelated managers", async t => {
  let actor = members[2];
  let assignedId = "ae2";
  let reminderOwner = "ae2";
  let status = "SCHEDULED";
  let race = false;
  let writes = 0;
  let reminderCount = 1;
  let reminderCreates = 0;
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => Reflect.set(target, key, original));
  };
  stub(prisma.user, "findMany", async () => members);
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.appointment, "findFirst", async ({ where }: { where: { AND: { assignedStaffId?: { in: string[] } }[] } }) => {
    const ids = where.AND[0].assignedStaffId?.in;
    if (ids && !ids.includes(assignedId)) return null;
    return { id: "appt", assignedStaffId: assignedId, createdById: "ae2", status,
      startsAt: new Date("2026-12-05T10:00:00Z"), updatedAt: new Date(), reminderMinutesBefore: 5,
      type: "CALL", title: "Client call", company: { name: "Company" } };
  });
  stub(prisma.appointment, "updateMany", async ({ data }: { data: { assignedStaffId: string } }) => {
    if (race) return { count: 0 };
    writes++; assignedId = data.assignedStaffId; return { count: 1 };
  });
  stub(prisma.reminder, "updateMany", async ({ data }: { data: Row }) => {
    reminderOwner = String(data.userId); assert.equal(data.status, "PENDING");
    assert.equal(data.deliveredAt, null); assert.equal(data.snoozedUntil, null);
    assert.equal((data.remindAt as Date).toISOString(), "2026-12-05T09:55:00.000Z");
    return { count: reminderCount };
  });
  stub(prisma.reminder, "create", async ({ data }: { data: Row }) => {
    reminderCreates++; assert.equal(data.userId, "ae1"); assert.equal(data.appointmentId, "appt"); return data;
  });
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma));
  async function call(target: string, currentStaffId = "ae2") {
    const token = await signSessionToken({ ...actor, sub: actor.id });
    return workAsyncStorage.run({ route: "/api/appointments/appt/reassign" }, () => workUnitAsyncStorage.run({
      type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined },
    }, () => POST(new Request("http://localhost/api/appointments/appt/reassign", {
      method: "POST", body: JSON.stringify({ assignedStaffId: target, currentStaffId }),
    }), { params: Promise.resolve({ id: "appt" }) })));
  }
  for (const target of ["outside", "inactive", "executive", "manager", "missing", "ae2"]) {
    assert.equal((await call(target)).status, 403, target);
  }
  actor = members[3]; assert.equal((await call("ae1")).status, 404);
  actor = members[4]; assert.equal((await call("ae1")).status, 404);
  actor = members[2];
  assert.equal((await call("ae1", "old")).status, 409);
  status = "COMPLETED"; assert.equal((await call("ae1")).status, 409); status = "SCHEDULED";
  race = true; assert.equal((await call("ae1")).status, 409); race = false;
  assert.equal(writes, 0); assert.equal(reminderOwner, "ae2");
  assert.equal((await call("ae1")).status, 200);
  assert.equal(assignedId, "ae1"); assert.equal(reminderOwner, "ae1");
  assert.equal((await call("ae2")).status, 409);
  // The creator loses appointment access once assigned to their peer.
  assert.deepEqual((await crmReadScopes(members[5])).appointment, { assignedStaffId: { in: ["ae2"] } });
  assert.deepEqual((await crmReadScopes(members[4])).appointment, { assignedStaffId: { in: ["ae1"] } });
  actor = members[2]; assignedId = "ae2"; reminderCount = 0;
  assert.equal((await call("ae1")).status, 200); assert.equal(reminderCreates, 1);
});
