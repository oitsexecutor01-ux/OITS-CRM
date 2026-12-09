import assert from "node:assert/strict";
import { test } from "node:test";
import type { UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { POST } from "../src/app/api/auth/login/route";
import { systemPrisma as prisma } from "../src/lib/prisma";

test("local Founder credentials create one database-backed account without overriding an existing login", async (t) => {
  const email = "founder@example.invalid";
  const password = "local-test-password";
  const previous = { email: process.env.FOUNDER_EMAIL, password: process.env.FOUNDER_PASSWORD };
  const originals = { find: prisma.user.findUnique, create: prisma.user.createMany };
  process.env.FOUNDER_EMAIL = email;
  process.env.FOUNDER_PASSWORD = password;
  t.after(() => {
    if (previous.email === undefined) delete process.env.FOUNDER_EMAIL;
    else process.env.FOUNDER_EMAIL = previous.email;
    if (previous.password === undefined) delete process.env.FOUNDER_PASSWORD;
    else process.env.FOUNDER_PASSWORD = previous.password;
    Reflect.set(prisma.user, "findUnique", originals.find);
    Reflect.set(prisma.user, "createMany", originals.create);
  });

  let user: { id: string; name: string; email: string; passwordHash: string; role: UserRole; isActive: boolean } | null = null;
  let created = 0;
  Reflect.set(prisma.user, "findUnique", async () => user);
  Reflect.set(prisma.user, "createMany", async ({ data, skipDuplicates }: {
    data: { email: string; name: string; passwordHash: string; role: UserRole; orgRole: string }; skipDuplicates: boolean;
  }) => {
    assert.equal(skipDuplicates, true);
    assert.equal(data.orgRole, "FOUNDER");
    assert.equal(data.role, "FOUNDER_ADMIN");
    assert.equal(await bcrypt.compare(password, data.passwordHash), true);
    user = { id: "founder", ...data, isActive: true };
    created++;
    return { count: 1 };
  });

  const signIn = (candidate: string, address = email) => POST(new Request("http://localhost/api/auth/login", {
    method: "POST", body: JSON.stringify({ email: address, password: candidate }),
  }));
  assert.equal((await signIn("wrong-password")).status, 401);
  assert.equal((await signIn(password, "other@example.invalid")).status, 401);
  assert.equal(created, 0);
  const response = await signIn(password);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("set-cookie") || "", /oits_crm_session=/);
  assert.equal((await signIn(password)).status, 200);
  assert.equal(created, 1);
  assert(user);
  (user as { isActive: boolean }).isActive = false;
  assert.equal((await signIn(password)).status, 401);
  assert.equal(created, 1);
});
