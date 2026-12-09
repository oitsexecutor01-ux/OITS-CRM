import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { OrgRole, UserRole } from "@prisma/client";
import { prisma, systemPrisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { PATCH } from "../src/app/api/profile/password/route";
import { POST as login } from "../src/app/api/auth/login/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("all roles can change their own password after verification and sign in with the new password", async (t) => {
  const originalFind = prisma.user.findUnique;
  const originalLoginFind = systemPrisma.user.findUnique;
  const originalUpdate = prisma.user.updateMany;
  t.after(() => {
    prisma.user.findUnique = originalFind;
    systemPrisma.user.findUnique = originalLoginFind;
    prisma.user.updateMany = originalUpdate;
  });
  const originalHash = await bcrypt.hash("old-password", 4);
  const cases = [
    ...Object.values(OrgRole).map(orgRole => ({ orgRole, role: UserRole.SALES_STAFF })),
    ...Object.values(UserRole).map(role => ({ orgRole: null, role })),
  ];
  for (const [index, roles] of cases.entries()) {
    const account = { id: `user-${index}`, name: "Test User", email: `user-${index}@example.invalid`, ...roles, isActive: true };
    let savedHash = originalHash;
    let updates = 0;
    let conflict = false;
    Reflect.set(prisma.user, "findUnique", async (args: { where: { id?: string; email?: string } }) => {
      if (args.where.id) assert.equal(args.where.id, account.id);
      if (args.where.email) assert.equal(args.where.email, account.email);
      return { ...account, passwordHash: savedHash };
    });
    Reflect.set(systemPrisma.user, "findUnique", prisma.user.findUnique);
    Reflect.set(prisma.user, "updateMany", async (args: { where: Record<string, unknown>; data: { passwordHash: string } }) => {
      assert.deepEqual(args.where, { id: account.id, isActive: true, archivedAt: null, passwordHash: originalHash });
      if (conflict) return { count: 0 };
      assert.notEqual(args.data.passwordHash, "new-password");
      assert.ok(await bcrypt.compare("new-password", args.data.passwordHash));
      savedHash = args.data.passwordHash;
      updates++;
      return { count: 1 };
    });
    const token = await signSessionToken({ sub: account.id, email: account.email, name: account.name, role: account.role });
    const call = (body: unknown, authenticated = true) => workAsyncStorage.run({ route: "/api/profile/password" }, () =>
      workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: {
        get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      } }, () => PATCH(new Request("http://localhost/api/profile/password", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }))));
    const valid = { currentPassword: "old-password", newPassword: "new-password", confirmPassword: "new-password" };
    assert.equal((await call(valid, false)).status, 401);
    assert.equal((await call({ ...valid, currentPassword: "incorrect" })).status, 400);
    assert.equal((await call({ ...valid, newPassword: "old-password", confirmPassword: "old-password" })).status, 400);
    for (const invalid of [
      { ...valid, currentPassword: "" },
      { ...valid, confirmPassword: "does-not-match" },
      { ...valid, newPassword: "short", confirmPassword: "short" },
      { ...valid, newPassword: "      ", confirmPassword: "      " },
      { ...valid, newPassword: "é".repeat(37), confirmPassword: "é".repeat(37) },
      { ...valid, id: "another-user" },
      { ...valid, role: "FOUNDER_ADMIN" },
    ]) assert.equal((await call(invalid)).status, 400);
    assert.equal(updates, 0);
    if (index === 0) {
      conflict = true;
      assert.equal((await call(valid)).status, 409, "Concurrent account changes must not be overwritten");
      conflict = false;
    }
    const changed = await call(valid);
    assert.equal(changed.status, 200);
    assert.deepEqual(await changed.json(), { ok: true }, "Never return password hashes");
    assert.equal(updates, 1);
    const signIn = (password: string) => login(new Request("http://localhost/api/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: account.email, password }),
    }));
    assert.equal((await signIn("old-password")).status, 401);
    const signedIn = await signIn("new-password");
    assert.equal(signedIn.status, 200);
    assert.equal((await signedIn.json()).user.id, account.id);
  }
});
