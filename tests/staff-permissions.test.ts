import assert from "node:assert/strict";
import { test } from "node:test";
import { PERMISSION_KEYS } from "../src/lib/rbac";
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
