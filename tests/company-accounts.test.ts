import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { POST as signup } from "../src/app/api/auth/signup/route";
import { POST as verify } from "../src/app/api/auth/verify/route";
import { systemPrisma } from "../src/lib/prisma";

test("verification-enabled signup requires delivery setup and never falls back to an existing organization", async t => {
  const verificationMode = process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION;
  process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION = "true";
  t.after(() => { if (verificationMode === undefined) delete process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION; else process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION = verificationMode; });
  const previous = process.env.ACCOUNT_EMAIL_WEBHOOK_URL;
  delete process.env.ACCOUNT_EMAIL_WEBHOOK_URL;
  t.after(() => { if (previous === undefined) delete process.env.ACCOUNT_EMAIL_WEBHOOK_URL; else process.env.ACCOUNT_EMAIL_WEBHOOK_URL = previous; });
  const r = await signup(new Request("http://localhost/api/auth/signup", { method: "POST", body: JSON.stringify({ name: "New Owner", email: "new@example.invalid", password: "test-password", companyName: "New Company" }) }));
  assert.equal(r.status, 503);
  assert.equal(r.headers.has("set-cookie"), false);
});
test("verification-enabled signup creates an inactive company owner; only a single-use email token activates that account", async t => {
  const verificationMode = process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION;
  process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION = "true";
  t.after(() => { if (verificationMode === undefined) delete process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION; else process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION = verificationMode; });
  const env = { url: process.env.ACCOUNT_EMAIL_WEBHOOK_URL, secret: process.env.ACCOUNT_EMAIL_WEBHOOK_SECRET, app: process.env.APP_URL };
  Object.assign(process.env, { ACCOUNT_EMAIL_WEBHOOK_URL: "https://mail.example.invalid/send", ACCOUNT_EMAIL_WEBHOOK_SECRET: "test-mail-secret", APP_URL: "https://crm.example.invalid" });
  t.after(() => { for (const [key, value] of Object.entries({ ACCOUNT_EMAIL_WEBHOOK_URL: env.url, ACCOUNT_EMAIL_WEBHOOK_SECRET: env.secret, APP_URL: env.app })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  let staff: Record<string, unknown> | null = null;
  let accountToken: Record<string, unknown> | null = null;
  let deliveredToken = "";
  const tx = {
    organization: { create: async ({ data }: { data: object }) => ({ id: "company-b", ...data }) },
    user: {
      create: async ({ data }: { data: Record<string, unknown> }) => { staff = { id: "new-owner", ...data }; return staff; },
      findFirst: async () => staff,
      update: async ({ data }: { data: Record<string, unknown> }) => { Object.assign(staff!, data); return staff; },
    },
    serviceCatalog: { create: async ({ data }: { data: Record<string, unknown> }) => { assert.equal(data.organizationId, "company-b"); return data; } },
    accountToken: {
      create: async ({ data }: { data: Record<string, unknown> }) => { accountToken = { id: "verification", ...data }; return accountToken; },
      findUnique: async ({ where }: { where: { tokenHash: string } }) => accountToken?.tokenHash === where.tokenHash ? accountToken : null,
      deleteMany: async () => { if (!accountToken) return { count: 0 }; accountToken = null; return { count: 1 }; },
    },
  };
  const originalTransaction = systemPrisma.$transaction;
  Reflect.set(systemPrisma, "$transaction", async (work: (db: typeof tx) => Promise<unknown>) => work(tx));
  t.after(() => { Reflect.set(systemPrisma, "$transaction", originalTransaction); });
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const payload = JSON.parse(String(init.body)); deliveredToken = new URL(payload.url).searchParams.get("token")!;
    assert.equal(payload.to, "owner@example.invalid"); assert.equal(payload.kind, "verify");
    assert.equal((init.headers as Record<string, string>).authorization, "Bearer test-mail-secret");
    return new Response("ok");
  });
  const r = await signup(new Request("http://localhost/api/auth/signup", { method: "POST", body: JSON.stringify({ name: "New Owner", email: "OWNER@example.invalid", password: "test-password", companyName: "Company B" }) }));
  assert.equal(r.status, 201); assert.equal(r.headers.has("set-cookie"), false);
  assert.equal((staff as unknown as Record<string, unknown>).organizationId, "company-b");
  assert.equal((staff as unknown as Record<string, unknown>).isActive, false);
  assert.equal((staff as unknown as Record<string, unknown>).isOwner, true);
  assert.equal((accountToken as unknown as Record<string, unknown>).tokenHash, createHash("sha256").update(deliveredToken).digest("hex"));
  assert.equal(JSON.stringify(await r.json()).includes(deliveredToken), false);
  const redeem = () => verify(new Request("http://localhost/api/auth/verify", { method: "POST", body: JSON.stringify({ token: deliveredToken }) }));
  assert.equal((await redeem()).status, 200);
  assert.equal((staff as unknown as Record<string, unknown>).isActive, true);
  assert.equal((await redeem()).status, 400);
});

test("typed titles grant no extra authority and delegated managers cannot grant permissions they lack", async t => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { prisma } = await import("../src/lib/prisma");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const { POST } = await import("../src/app/api/users/route");
  const { PATCH } = await import("../src/app/api/users/[id]/route");
  let actor = { id: "owner", name: "Owner", email: "owner@example.invalid", role: "FOUNDER_ADMIN" as "FOUNDER_ADMIN" | "SALES_STAFF", orgRole: "FOUNDER" as "FOUNDER" | "EXECUTIVE", roleTitle: "Owner", organizationId: "b", isActive: true, isOwner: true, manageTeam: true, permissions: [] as string[] };
  let created: Record<string, unknown> | null = null;
  const originals = { find: prisma.user.findUnique, first: prisma.user.findFirst, many: prisma.user.findMany, create: prisma.user.create, update: prisma.user.update };
  Reflect.set(prisma.user, "findUnique", async ({ where }: { where: { id: string } }) => where.id === "new-staff" ? created : { ...actor, organization: { subscriptionPlan: "team" } });
  Reflect.set(prisma.user, "findFirst", async ({ where }: { where: { id: string } }) => where.id === "outside" ? null : actor);
  Reflect.set(prisma.user, "findMany", async () => created ? [actor, created] : [actor]);
  Reflect.set(prisma.user, "create", async ({ data }: { data: Record<string, unknown> }) => { created = { id: "new-staff", ...data }; return created; });
  Reflect.set(prisma.user, "update", async ({ data }: { data: Record<string, unknown> }) => {
    Object.assign(created!, Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)));
    return created;
  });
  t.after(() => { Reflect.set(prisma.user, "findUnique", originals.find); Reflect.set(prisma.user, "findFirst", originals.first); Reflect.set(prisma.user, "findMany", originals.many); Reflect.set(prisma.user, "create", originals.create); Reflect.set(prisma.user, "update", originals.update); });
  async function asActor(route: string, action: () => Promise<Response>) {
    const token = await signSessionToken({ sub: actor.id, name: actor.name, email: actor.email, role: actor.role });
    return workAsyncStorage.run({ route }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, action));
  }
  const add = (fields: Record<string, unknown>) => asActor("/api/users", () => POST(new Request("http://localhost/api/users", { method: "POST", body: JSON.stringify({ name: "Staff", email: "staff@example.invalid", password: "test-password", ...fields }) })));
  const edit = (permissions: string[]) => asActor("/api/users/new-staff", () => PATCH(new Request("http://localhost/api/users/new-staff", { method: "PATCH", body: JSON.stringify({ permissions }) }), { params: Promise.resolve({ id: "new-staff" }) }));
  assert.equal((await add({ roleTitle: "CEO", departmentName: "Creative", reportsToId: "owner" })).status, 201);
  assert.equal((created as unknown as Record<string, unknown>).role, "SALES_STAFF");
  assert.equal((created as unknown as Record<string, unknown>).roleTitle, "CEO");
  assert.equal((created as unknown as Record<string, unknown>).departmentName, "Creative");
  const { PERMISSION_KEYS } = await import("../src/lib/rbac");
  assert.equal((await add({ roleTitle: "Creative Head", departmentName: "Editing", reportsToId: "owner", manageTeam: true, invite: true, permissions: PERMISSION_KEYS })).status, 201);
  assert.deepEqual((created as unknown as Record<string, unknown>).permissions, PERMISSION_KEYS);
  assert.equal((created as unknown as Record<string, unknown>).isActive, false);
  const ownerEdit = await edit(["companies:delete"]);
  assert.equal(ownerEdit.status, 200);
  assert.deepEqual((await ownerEdit.json()).user.permissions, ["companies:delete"]);
  assert.equal((await add({ roleTitle: "Manager", reportsToId: "outside" })).status, 403);
  actor = { ...actor, id: "staff", role: "SALES_STAFF", orgRole: "EXECUTIVE", roleTitle: "CEO", isOwner: false, manageTeam: false };
  assert.equal((await add({ roleTitle: "Assistant" })).status, 403);
  assert.equal((await add({ orgRole: "ASSISTANT_EXECUTIVE" })).status, 400);
  actor.manageTeam = true;
  assert.equal((await add({ roleTitle: "Assistant", permissions: ["companies:delete"] })).status, 403);
  (created as unknown as Record<string, unknown>).reportsToId = actor.id;
  actor.permissions = ["companies:read", "handoffs:assign"];
  const delegatedEdit = await edit(["companies:read", "companies:delete", "handoffs:assign"]);
  assert.equal(delegatedEdit.status, 200);
  assert.deepEqual((await delegatedEdit.json()).user.permissions, ["companies:read", "companies:delete", "handoffs:assign"]);
  assert.equal((await edit(["oculix:review"])).status, 403);
  const cleared = await edit([]);
  assert.equal(cleared.status, 200);
  assert.deepEqual((await cleared.json()).user.permissions, ["companies:delete"]);
});

test("direct signup works without email settings and signs into a fresh isolated company", async t => {
  const keys = ["SIGNUP_REQUIRE_EMAIL_VERIFICATION", "ACCOUNT_EMAIL_WEBHOOK_URL", "ACCOUNT_EMAIL_WEBHOOK_SECRET", "APP_URL"] as const;
  const saved = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  for (const key of keys) delete process.env[key];
  t.after(() => { for (const key of keys) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; } });
  let staff: Record<string, unknown> | null = null;
  let catalogCompany = "";
  let createdCompanies = 0;
  const tx = {
    organization: { create: async ({ data }: { data: { name: string } }) => { createdCompanies++; return { id: "direct-company", ...data }; } },
    user: { create: async ({ data }: { data: Record<string, unknown> }) => { staff = { id: "direct-owner", ...data }; return staff; } },
    serviceCatalog: { create: async ({ data }: { data: { organizationId: string } }) => { catalogCompany = data.organizationId; return data; } },
    accountToken: { create: async () => { throw new Error("Direct signup must not create verification tokens"); } },
  };
  const original = systemPrisma.$transaction;
  Reflect.set(systemPrisma, "$transaction", async (work: (db: typeof tx) => Promise<unknown>) => work(tx));
  t.after(() => { Reflect.set(systemPrisma, "$transaction", original); });
  const email = t.mock.method(globalThis, "fetch", async () => { throw new Error("Direct signup must not send email"); });
  const request = () => new Request("http://localhost/api/auth/signup", { method: "POST", body: JSON.stringify({ name: "Athi", companyName: "ABC Company", email: "ABC@example.invalid", password: "test-password" }) });
  for (const mode of [undefined, "false"]) {
    if (mode === undefined) delete process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION;
    else process.env.SIGNUP_REQUIRE_EMAIL_VERIFICATION = mode;
    const r = await signup(request());
    assert.equal(r.status, 201);
    assert.equal((await r.json()).verificationRequired, false);
    const cookie = r.headers.get("set-cookie") || "";
    assert.match(cookie, /oits_crm_session=/); assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=lax/i);
    const { verifySessionToken } = await import("../src/lib/auth");
    const token = cookie.match(/oits_crm_session=([^;]+)/)?.[1];
    assert(token);
    const session = await verifySessionToken(token);
    assert.equal(session?.sub, "direct-owner"); assert.equal(session?.email, "abc@example.invalid");
    assert.equal((staff as unknown as Record<string, unknown>).isActive, true);
    assert.equal((staff as unknown as Record<string, unknown>).isOwner, true);
    assert.equal((staff as unknown as Record<string, unknown>).organizationId, "direct-company");
    assert.equal(catalogCompany, "direct-company");
  }
  assert.equal(createdCompanies, 2); assert.equal(email.mock.callCount(), 0);
});
