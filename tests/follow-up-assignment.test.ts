import assert from "node:assert/strict";
import { test } from "node:test";
import type { Department } from "@prisma/client";
import { followUpReassignmentMembers } from "../src/lib/follow-up-assignment";
import type { OrgNode } from "../src/lib/organization";

test("follow-ups allow same-level department peers and downward assignment without widening read/manage permissions", () => {
  const members: (OrgNode & { department?: Department | null })[] = [
    { id: "founder", role: "FOUNDER_ADMIN", orgRole: "FOUNDER", department: null, isActive: true },
    { id: "manager1", role: "SALES_MANAGER", orgRole: "MANAGER", department: "MARKETING", reportsToId: "founder", isActive: true },
    { id: "manager2", role: "SALES_MANAGER", orgRole: "MANAGER", department: "MARKETING", reportsToId: "founder", isActive: true },
    { id: "exec1", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager1", isActive: true },
    { id: "exec2", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager2", isActive: true },
    { id: "ae1", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec1", isActive: true },
    { id: "ae2", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec2", isActive: true },
    { id: "other-department", role: "SALES_STAFF", orgRole: "EXECUTIVE", department: "ACCOUNTS", reportsToId: "manager1", isActive: true },
    { id: "inactive-peer", role: "SALES_STAFF", orgRole: "EXECUTIVE", department: "MARKETING", isActive: false },
    { id: "unassigned", role: "SALES_STAFF", orgRole: "EXECUTIVE", isActive: true },
  ];
  const candidates = (actor: string, owner = actor) => followUpReassignmentMembers(members.find(member => member.id === actor)!, owner, members).map(member => member.id);
  assert.deepEqual(candidates("exec1"), ["exec2", "ae1"], "Inherited department allows peers across managers, with only own subordinates below");
  assert.deepEqual(candidates("exec1", "ae1"), ["exec2"], "A managing Executive can hand managed work to a peer");
  assert.deepEqual(candidates("exec1", "exec2"), [], "A peer cannot take or reassign another peer's existing follow-up");
  assert.deepEqual(candidates("ae1"), ["ae2"]);
  assert(candidates("manager1").includes("manager2"));
  assert(!candidates("exec1").includes("manager1"));
  assert(!candidates("exec1").includes("other-department"));
  assert(!candidates("exec1").includes("inactive-peer"));
  assert(!candidates("exec1").includes("unassigned"));
  assert.deepEqual(candidates("unassigned"), [], "Missing departments do not make unrelated peers eligible");
  assert(candidates("founder", "exec1").includes("exec2"), "Existing superior reassignment remains available");
});
