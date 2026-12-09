import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import bcrypt from "bcryptjs";
import { systemPrisma } from "../src/lib/prisma";
import { POST as accept } from "../src/app/api/auth/accept-invite/route";
import { POST as login } from "../src/app/api/auth/login/route";

test("accepting a staff invitation activates only that company account and its new password works at login", async t => {
  const token = "b".repeat(64);
  const password = "new-staff-password";
  const staff = { id: "staff", name: "Charu", email: "charu@example.invalid", organizationId: "company-b", archivedAt: null, role: "SALES_STAFF" as const, isActive: false, passwordHash: await bcrypt.hash("random-placeholder-password", 10) };
  let invite: { id: string; tokenHash: string; kind: string; organizationId: string; userId: string; expiresAt: Date } | null = {
    id: "invite", tokenHash: createHash("sha256").update(token).digest("hex"), kind: "INVITE", organizationId: "company-b", userId: "staff", expiresAt: new Date(Date.now() + 60000),
  };
  const originalTransaction = systemPrisma.$transaction;
  const originalLoginFind = systemPrisma.user.findUnique;
  const tx = {
    accountToken: {
      findUnique: async () => invite,
      deleteMany: async () => { if (!invite) return { count: 0 }; invite = null; return { count: 1 }; },
    },
    user: {
      findFirst: async ({ where }: { where: { id: string; organizationId: string; isActive?: boolean } }) => where.id === staff.id && where.organizationId === staff.organizationId && (where.isActive === undefined || where.isActive === staff.isActive) ? staff : null,
      update: async ({ data }: { data: object }) => Object.assign(staff, data),
    },
  };
  Reflect.set(systemPrisma, "$transaction", async (work: (db: typeof tx) => Promise<unknown>) => work(tx));
  Reflect.set(systemPrisma.user, "findUnique", async ({ where }: { where: { email: string } }) => where.email === staff.email ? staff : null);
  t.after(() => { Reflect.set(systemPrisma, "$transaction", originalTransaction); Reflect.set(systemPrisma.user, "findUnique", originalLoginFind); });
  const signIn = (candidate: string) => login(new Request("http://localhost/api/auth/login", { method: "POST", body: JSON.stringify({ email: " CHARU@example.invalid ", password: candidate }) }));
  assert.equal((await signIn(password)).status, 401);
  const accepted = await accept(new Request("http://localhost/api/auth/accept-invite", { method: "POST", body: JSON.stringify({ token, password }) }));
  assert.equal(accepted.status, 200);
  const acceptedBody = await accepted.json();
  assert.equal(acceptedBody.signedIn, true);
  assert.equal(acceptedBody.user.email, staff.email);
  assert.equal(JSON.stringify(acceptedBody).includes("passwordHash"), false);
  const cookie = accepted.headers.get("set-cookie") || "";
  assert.match(cookie, /oits_crm_session=/);
  const { verifySessionToken } = await import("../src/lib/auth");
  const session = await verifySessionToken(cookie.match(/oits_crm_session=([^;]+)/)![1]);
  assert.equal(session?.sub, staff.id);
  assert.equal(staff.isActive, true);
  assert.equal(await bcrypt.compare(password, staff.passwordHash), true);
  assert.equal(staff.organizationId, "company-b");
  assert.equal((await signIn("random-placeholder-password")).status, 401);
  assert.equal((await signIn(password)).status, 200);
  assert.equal((await accept(new Request("http://localhost/api/auth/accept-invite", { method: "POST", body: JSON.stringify({ token, password: "another-password" }) }))).status, 400);
  assert.equal((await signIn(password)).status, 200);
  // An authorized reset link recovers an existing staff account without deleting it.
  invite = { id: "reset", tokenHash: createHash("sha256").update(token).digest("hex"), kind: "RESET_PASSWORD", organizationId: staff.organizationId, userId: staff.id, expiresAt: new Date(Date.now() + 60000) };
  const reset = await accept(new Request("http://localhost/api/auth/accept-invite", { method: "POST", body: JSON.stringify({ token, password: "recovered-staff-password" }) }));
  assert.equal(reset.status, 200);
  assert.equal((await signIn(password)).status, 401);
  assert.equal((await signIn("recovered-staff-password")).status, 200);
  staff.isActive = false;
  const inactiveLogin = await signIn("recovered-staff-password");
  assert.equal(inactiveLogin.status, 401);
  assert.equal((await inactiveLogin.json()).code, "ACCOUNT_INACTIVE");
  const wrongPassword = await signIn("incorrect-password");
  assert.equal((await wrongPassword.json()).code, undefined, "Do not disclose account state for incorrect credentials");
  invite = { id: "old-reset", tokenHash: createHash("sha256").update(token).digest("hex"), kind: "RESET_PASSWORD", organizationId: staff.organizationId, userId: staff.id, expiresAt: new Date(Date.now() + 60000) };
  assert.equal((await accept(new Request("http://localhost/api/auth/accept-invite", { method: "POST", body: JSON.stringify({ token, password: "cannot-reactivate-password" }) }))).status, 404);
  assert.equal(staff.isActive, false);
});
