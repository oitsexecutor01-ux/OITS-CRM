import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { supportTicketSchema } from "../src/lib/support-tickets";
import { GET, POST } from "../src/app/api/support-tickets/route";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { systemPrisma } from "../src/lib/prisma";
import { GET as adminGET, PATCH as adminPATCH } from "../src/app/api/platform-admin/tickets/route";
import { PLATFORM_COOKIE, signPlatformToken } from "../src/lib/platform-admin-auth";

test("ticket input accepts complaints and ideas, but rejects empty or oversized details", () => {
  assert.equal(supportTicketSchema.safeParse({ category: "COMPLAINT", subject: "Login issue", message: "I cannot sign in today." }).success, true);
  assert.equal(supportTicketSchema.safeParse({ category: "SUGGESTION", subject: "New idea", message: "Please add a summary view." }).success, true);
  assert.equal(supportTicketSchema.safeParse({ category: "OTHER", subject: "New idea", message: "Please add a summary view." }).success, false);
  assert.equal(supportTicketSchema.safeParse({ category: "COMPLAINT", subject: "x", message: "too short" }).success, false);
  assert.equal(supportTicketSchema.safeParse({ category: "COMPLAINT", subject: "Long", message: "x".repeat(5001) }).success, false);
});

test("platform ticket notification and review require platform sign-in", async t => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const stub = (key: string, value: unknown) => {
    const original = Reflect.get(systemPrisma.supportTicket, key);
    Reflect.set(systemPrisma.supportTicket, key, value);
    t.after(() => Reflect.set(systemPrisma.supportTicket, key, original));
  };
  let countWhere: Record<string, unknown> | undefined;
  let updateWhere: Record<string, unknown> | undefined;
  let listSkip: number | undefined;
  stub("count", async (args?: { where: Record<string, unknown> }) => { if (args) countWhere = args.where; return 2; });
  stub("findMany", async (args: { skip: number }) => { listSkip = args.skip; return []; });
  stub("updateMany", async (args: { where: Record<string, unknown> }) => { updateWhere = args.where; return { count: 1 }; });
  const token = await signPlatformToken();
  let signedIn = false;
  const call = (method: "GET" | "PATCH", origin = "http://localhost", query = "?summary=1") => workAsyncStorage.run({ route: "/api/platform-admin/tickets" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: {
    get: (name: string) => signedIn && name === PLATFORM_COOKIE ? { value: token } : undefined,
  } }, () => method === "GET"
    ? adminGET(new Request(`http://localhost/api/platform-admin/tickets${query}`))
    : adminPATCH(new Request("http://localhost/api/platform-admin/tickets", { method, headers: { origin }, body: JSON.stringify({ id: "ticket-1" }) }))));
  assert.equal((await call("GET")).status, 401);
  signedIn = true;
  assert.deepEqual(await (await call("GET")).json(), { unread: 2 });
  assert.deepEqual(countWhere, { viewedAt: null });
  assert.equal((await call("GET", "http://localhost", "?page=2")).status, 200);
  assert.equal(listSkip, 100);
  assert.equal((await call("PATCH", "https://outside.example")).status, 403);
  assert.equal((await call("PATCH")).status, 200);
  assert.deepEqual(updateWhere, { id: "ticket-1", viewedAt: null });
});

test("ticket API requires sign-in, rejects another origin, and scopes records to the sender", async t => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const stub = (target: object, key: string, value: unknown) => {
    const original = Reflect.get(target, key);
    Reflect.set(target, key, value);
    t.after(() => Reflect.set(target, key, original));
  };
  const user = { id: "ticket-user", organizationId: "ticket-org", name: "Staff", email: "staff@example.invalid", role: "SALES_STAFF" as const, isActive: true, organization: { isSuspended: false } };
  stub(prisma.user, "findUnique", async () => user);
  let listWhere: Record<string, unknown> | undefined;
  let createData: Record<string, unknown> | undefined;
  stub(prisma.supportTicket, "findMany", async (args: { where: Record<string, unknown> }) => { listWhere = args.where; return []; });
  stub(prisma.supportTicket, "create", async (args: { data: Record<string, unknown> }) => { createData = args.data; return { id: "ticket-1", ...args.data }; });
  const token = await signSessionToken({ sub: user.id, name: user.name, email: user.email, role: user.role });
  let signedIn = false;
  const call = (method: "GET" | "POST", body?: unknown, origin = "http://localhost") => workAsyncStorage.run({ route: "/api/support-tickets" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: {
    get: (name: string) => signedIn && name === SESSION_COOKIE_NAME ? { value: token } : undefined,
  } }, () => method === "GET" ? GET() : POST(new Request("http://localhost/api/support-tickets", { method, headers: { origin }, body: JSON.stringify(body) }))));
  const valid = { category: "COMPLAINT", subject: "Login issue", message: "I cannot sign in today." };
  assert.equal((await call("GET")).status, 401);
  assert.equal((await call("POST", valid)).status, 401);
  signedIn = true;
  assert.equal((await call("POST", valid, "https://outside.example")).status, 403);
  assert.equal((await call("POST", { ...valid, category: "OTHER" })).status, 400);
  assert.equal((await call("GET")).status, 200);
  assert.equal(listWhere?.createdById, user.id);
  assert.equal((await call("POST", valid)).status, 201);
  assert.equal(createData?.createdById, user.id);
  assert.equal(createData?.organizationId, user.organizationId);
});
