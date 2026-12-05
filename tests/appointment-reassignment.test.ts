import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { OrgRole } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { appointmentAssignees } from "../src/lib/appointment-assignment";
import { POST } from "../src/app/api/appointments/[id]/reassign/route";
import { GET as list, POST as create } from "../src/app/api/appointments/route";
import { PATCH as edit, DELETE as remove } from "../src/app/api/appointments/[id]/route";
import { GET as calendar } from "../src/app/api/appointments/[id]/ics/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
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


test("retired appointment endpoints direct authenticated users to Follow-ups and cannot create or change work", async t => {
  let authenticated = true;
  const original = prisma.user.findUnique;
  t.after(() => { prisma.user.findUnique = original; });
  Reflect.set(prisma.user, "findUnique", async () => members[2]);
  const token = await signSessionToken({ ...members[2], sub: members[2].id });
  for (const handler of [list, create, edit, remove, POST, calendar]) {
    const call = () => workAsyncStorage.run({ route: "/api/appointments" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => handler(new Request("http://localhost/api/appointments"), { params: Promise.resolve({ id: "old-appointment" }) })));
    const response = await call();
    assert.equal(response.status, 410);
    assert.equal((await response.json()).code, "APPOINTMENTS_RETIRED");
    authenticated = false; assert.equal((await call()).status, 401); authenticated = true;
  }
});
