import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { Prisma, UserRole } from "@prisma/client";
import { ApiError } from "../src/lib/api-helpers";
import { canEditWork } from "../src/lib/work-permissions";
import { assertAssignment, assertLinkedWork, assertWorkOwner } from "../src/lib/work-access";

const staff = { id: "staff-a", role: "SALES_STAFF" as const };
const other = { id: "staff-b", role: "SALES_STAFF" as const };

for (const role of ["SALES_STAFF", "DELIVERY_STAFF"] as const) {
  test(`${role}: own work editable, other staff and unassigned work read-only`, () => {
    const user = { ...staff, role };
    assert.equal(canEditWork(user, user.id), true);
    assert.equal(canEditWork(user, other.id), false);
    assert.equal(canEditWork(user, null), false);
    assert.throws(() => assertWorkOwner(user, other.id), { status: 403 });
    assert.throws(() => assertAssignment(user, other.id), { status: 403 });
    assert.throws(() => assertAssignment(user, null, user.id), { status: 403 });
    assert.doesNotThrow(() => assertAssignment(user, user.id, user.id));
  });
}
for (const role of ["FOUNDER_ADMIN", "SALES_MANAGER"] as const) {
  test(`${role}: has write permissions on work within the route scope`, () => {
    const user = { id: "manager", role };
    assert.equal(canEditWork(user, null), true);
    assert.doesNotThrow(() => assertWorkOwner(user, staff.id));
    assert.doesNotThrow(() => assertAssignment(user, other.id, staff.id));
  });
}

test("linked quotation/activity access follows enquiry owner even when company has a different owner", async () => {
  const tx = {
    enquiry: { findUnique: async () => ({ ownerId: staff.id }) },
    company: { findUnique: async () => ({ assignedStaffId: other.id }) },
    contact: { findUnique: async () => ({ companyId: "company" }) },
    lead: { findUnique: async () => ({ assignedStaffId: other.id }) },
  } as unknown as Prisma.TransactionClient;
  await assertLinkedWork(tx, staff, { enquiryId: "enquiry", companyId: "company" });
  await assert.rejects(assertLinkedWork(tx, other, { enquiryId: "enquiry", companyId: "company" }), { status: 403 });
  await assert.rejects(assertLinkedWork(tx, staff, { contactId: "contact" }), { status: 403 });
  await assert.rejects(assertLinkedWork(tx, staff, { enquiryId: "enquiry", leadId: "lead" }), { status: 403 });
});

test("authenticated enquiry routes reject unrelated reads, writes and reassignment", async () => {
  // Run real handlers inside Next's request context, with signed sessions and an isolated database stub.
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { prisma } = await import("../src/lib/prisma");
  const route = await import("../src/app/api/enquiries/[id]/route");
  const followups = await import("../src/app/api/follow-ups/[id]/route");
  const quotations = await import("../src/app/api/quotations/[id]/route");
  const restores: Array<() => void> = [];
  function stub(target: object, key: string, value: unknown) {
    const saved = Reflect.get(target, key);
    Reflect.set(target, key, value);
    restores.push(() => { Reflect.set(target, key, saved); });
  }
  let user: { id: string; role: UserRole } = other;
  let writes = 0;
  const enquiry = { id: "e1", title: "Website", companyId: "c1", ownerId: staff.id, stage: "NEW", handoffs: [], contactId: null };
  stub(prisma.user, "findUnique", async () => ({ ...user, name: "Test", email: "test@example.invalid", isActive: true }));
  type ScopedWork = { where: { AND?: Array<{ ownerId?: { in: string[] }; createdById?: { in: string[] }; OR?: unknown[] }> } };
  const canSee = ({ where }: ScopedWork) => {
    const scope = where.AND?.[0];
    return !scope || !Object.keys(scope).length ||
      (scope.ownerId ?? scope.createdById)?.in.includes(staff.id) === true ||
      (scope.OR !== undefined && user.id === staff.id);
  };
  stub(prisma.enquiry, "findUnique", async (args: ScopedWork) => canSee(args) ? enquiry : null);
  stub(prisma.enquiry, "update", async () => { writes++; return { ...enquiry, stage: "QUALIFIED" }; });
  stub(prisma.followUp, "findUnique", async (args: ScopedWork) => canSee(args) ? { id: "f1", assignedToId: staff.id } : null);
  stub(prisma.quotation, "findUnique", async (args: ScopedWork) => canSee(args) ? { id: "q1", enquiryId: enquiry.id } : null);
  stub(prisma.quotation, "findUniqueOrThrow", async (args: ScopedWork) => {
    if (!canSee(args)) throw new ApiError("Quotation not found.", 404);
    return { id: "q1", enquiryId: enquiry.id };
  });
  stub(prisma.quotation, "delete", async () => { writes++; return {}; });
  stub(prisma.activity, "create", async () => { writes++; return {}; });
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => Promise<unknown>) => fn(prisma));
  const params = { params: Promise.resolve({ id: "e1" }) };
  async function call(handler: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>, method: string, body?: object) {
    const token = await signSessionToken({ sub: user.id, email: "test@example.invalid", name: "Test", role: user.role });
    return workAsyncStorage.run({ route: "/api/enquiries/[id]" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => handler(new Request("http://localhost/api/enquiries/e1", { method, ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}) }), params)));
  }
  try {
    assert.equal((await call(route.GET, "GET")).status, 404);
    assert.equal((await call(route.PATCH, "PATCH", { stage: "QUALIFIED" })).status, 404);
    assert.equal((await call(route.PATCH, "PATCH", { ownerId: other.id })).status, 404);
    assert.equal((await call(followups.PATCH, "PATCH", { action: "COMPLETE" })).status, 404);
    assert.equal((await call(quotations.PATCH, "PATCH", { status: "ACCEPTED" })).status, 404);
    assert.equal((await call(quotations.DELETE, "DELETE")).status, 404);
    assert.equal(writes, 0);
    user = staff;
    assert.equal((await call(route.PATCH, "PATCH", { ownerId: other.id })).status, 403);
    assert.equal(writes, 0);
    assert.equal((await call(route.PATCH, "PATCH", { stage: "QUALIFIED" })).status, 200);
    user = { id: "manager", role: "SALES_MANAGER" };
    assert.equal((await call(route.PATCH, "PATCH", { stage: "QUALIFIED" })).status, 404);
    user = { id: "founder", role: "FOUNDER_ADMIN" };
    assert.equal((await call(route.PATCH, "PATCH", { stage: "QUALIFIED" })).status, 200);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});
