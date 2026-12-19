import test from "node:test";
import assert from "node:assert/strict";
import {
  assertCanAllocateToStaff,
  assertCanReadStaffFinance,
  resolveFinanceAccessFromNodes,
  roundMoney,
  sanitizeBillFilename,
  toMoneyNumber,
  parseSafeDate,
} from "../src/lib/staff-finance-access";
import type { OrgNode } from "../src/lib/organization";

const nodes: OrgNode[] = [
  { id: "admin-1", role: "FOUNDER_ADMIN", orgRole: "FOUNDER", reportsToId: null, isActive: true, isOwner: true },
  { id: "mgr-a", role: "SALES_MANAGER", orgRole: "MANAGER", reportsToId: "admin-1", isActive: true },
  { id: "staff-a1", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "mgr-a", isActive: true },
  { id: "staff-a2", role: "SALES_STAFF", orgRole: "TEAM_MEMBER", reportsToId: "staff-a1", isActive: true },
  { id: "staff-a-inactive", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "mgr-a", isActive: false },
  { id: "mgr-b", role: "SALES_MANAGER", orgRole: "MANAGER", reportsToId: "admin-1", isActive: true },
  { id: "staff-b1", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "mgr-b", isActive: true },
];

test("admin can read all staff and allocate only to active staff", () => {
  const access = resolveFinanceAccessFromNodes(nodes[0], nodes);
  assert.equal(access.roleScope, "ADMIN");
  assert.ok(access.readableStaffIds.includes("staff-a1"));
  assert.ok(access.readableStaffIds.includes("staff-b1"));
  assert.ok(access.readableStaffIds.includes("staff-a-inactive"));

  assert.ok(access.allocatableStaffIds.includes("staff-a1"));
  assert.ok(access.allocatableStaffIds.includes("staff-b1"));
  assert.ok(!access.allocatableStaffIds.includes("staff-a-inactive"));

  assert.doesNotThrow(() => assertCanAllocateToStaff(access, "staff-b1"));
  assert.throws(() => assertCanAllocateToStaff(access, "staff-a-inactive"), /active staff/i);
});

test("manager can only see and allocate to active staff in their own reporting branch", () => {
  const access = resolveFinanceAccessFromNodes(nodes[1], nodes);
  assert.equal(access.roleScope, "MANAGER");

  // Can read own + reporting branch (including nested report staff-a2)
  assert.deepEqual(
    new Set(access.readableStaffIds),
    new Set(["mgr-a", "staff-a1", "staff-a2", "staff-a-inactive"]),
  );
  // Can allocate ONLY to active subordinates (not self, not inactive, not another manager's staff)
  assert.deepEqual(new Set(access.allocatableStaffIds), new Set(["staff-a1", "staff-a2"]));

  assert.doesNotThrow(() => assertCanReadStaffFinance(access, "staff-a1"));
  assert.doesNotThrow(() => assertCanReadStaffFinance(access, "staff-a2"));
  assert.doesNotThrow(() => assertCanAllocateToStaff(access, "staff-a1"));

  // Tampering checks
  assert.throws(() => assertCanReadStaffFinance(access, "staff-b1"), /permission/i);
  assert.throws(() => assertCanReadStaffFinance(access, "mgr-b"), /permission/i);
  assert.throws(() => assertCanAllocateToStaff(access, "staff-b1"), /responsibility/i);
  assert.throws(() => assertCanAllocateToStaff(access, "mgr-a"), /responsibility/i);
  assert.throws(() => assertCanAllocateToStaff(access, "staff-a-inactive"), /responsibility/i);
});

test("staff can only read their own finance data and cannot allocate", () => {
  const access = resolveFinanceAccessFromNodes(nodes[6], nodes);
  assert.equal(access.roleScope, "STAFF");
  assert.deepEqual(access.readableStaffIds, ["staff-b1"]);
  assert.deepEqual(access.allocatableStaffIds, []);

  assert.equal(assertCanReadStaffFinance(access, "staff-b1"), "staff-b1");
  assert.equal(assertCanReadStaffFinance(access, null), null);

  // Tampering with staffId must throw 403 error
  assert.throws(() => assertCanReadStaffFinance(access, "staff-a1"), /permission/i);
  assert.throws(() => assertCanReadStaffFinance(access, "mgr-b"), /permission/i);
  assert.throws(() => assertCanAllocateToStaff(access, "staff-b1"), /managers and admins/i);
});

test("manager role with no active subordinates falls back to personal staff view", () => {
  const soloManagerNodes: OrgNode[] = [
    { id: "admin-1", role: "FOUNDER_ADMIN", orgRole: "FOUNDER", reportsToId: null, isActive: true, isOwner: true },
    { id: "solo-mgr", role: "SALES_MANAGER", orgRole: "MANAGER", reportsToId: "admin-1", isActive: true, manageTeam: true },
  ];
  const access = resolveFinanceAccessFromNodes(soloManagerNodes[1], soloManagerNodes);
  assert.equal(access.roleScope, "STAFF");
  assert.deepEqual(access.readableStaffIds, ["solo-mgr"]);
  assert.deepEqual(access.allocatableStaffIds, []);
});

test("money rounding, date parsing, and filename sanitization", () => {
  assert.equal(roundMoney(100.1 + 200.2), 300.3);
  assert.equal(toMoneyNumber("450.556"), 450.56);
  assert.equal(toMoneyNumber(null), 0);

  const d = parseSafeDate("2026-12-19");
  assert.equal(d.toISOString(), "2026-12-19T00:00:00.000Z");
  assert.throws(() => parseSafeDate("not-a-date"), /valid date/i);

  assert.equal(sanitizeBillFilename("../../petrol bill!.png"), ".._.._petrol bill_.png");
});
