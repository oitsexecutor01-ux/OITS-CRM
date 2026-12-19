import assert from "node:assert/strict";
import { test } from "node:test";
import { hasUserPermission, PERMISSION_KEYS } from "../src/lib/rbac";
import { requestPermission } from "../src/lib/request-permission";
import { createUserSchema, updateUserSchema } from "../src/lib/validators";

test("staff creation and editing accept the complete permission list shown in the form", () => {
  assert(PERMISSION_KEYS.length > 60, "Reproduce the previous fixed-limit failure");
  const input = { name: "Charu", email: "charu@example.invalid", password: "test-password", roleTitle: "Creative Head", departmentName: "Editing", reportsToId: "owner", manageTeam: true, invite: true, permissions: [...PERMISSION_KEYS] };
  assert.deepEqual(createUserSchema.parse(input).permissions, PERMISSION_KEYS);
  assert.deepEqual(updateUserSchema.parse({ permissions: [...PERMISSION_KEYS] }).permissions, PERMISSION_KEYS);
  assert.equal(createUserSchema.safeParse({ ...input, permissions: ["unknown:permission"] }).success, false);
  assert.equal(updateUserSchema.safeParse({ permissions: ["unknown:permission"] }).success, false);
  assert.deepEqual(updateUserSchema.parse({ permissions: ["clients:read", "clients:read"] }).permissions, ["clients:read"]);
});

test("custom staff need explicit Companies delete access even with team management", () => {
  const staff = { role: "SALES_MANAGER" as const, roleTitle: "Manager", manageTeam: true,
    permissions: ["companies:read", "companies:write"] };
  assert(PERMISSION_KEYS.includes("companies:delete"));
  assert.equal(hasUserPermission(staff, "companies:delete"), false);
  staff.permissions.push("companies:delete");
  assert.equal(hasUserPermission(staff, "companies:delete"), true);
});

test("marking chat messages as read requires chat:read, not chat:write", () => {
  assert.equal(requestPermission("/api/chat/read", "POST"), "chat:read");
  assert.equal(requestPermission("/api/chat/messages", "POST"), "chat:write");
});
