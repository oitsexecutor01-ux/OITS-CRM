import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { SignJWT } from "jose";
import { dueRefresh } from "../src/lib/realtime/refresh-policy";
import { realtimeAudience, chatAudience, responseOwners } from "../src/lib/realtime/audience";
import { signRealtimeToken, verifyRealtimeToken, realtimeKey } from "../src/lib/realtime/token";
import { withRealtime } from "../src/lib/realtime/publish";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import type { ChatMember } from "../src/lib/chat-access";
import { GET as realtimeSession } from "../src/app/api/realtime/session/route";

const members: ChatMember[] = [
  { id: "founder", name: "Founder", role: "FOUNDER_ADMIN", orgRole: "FOUNDER", department: null, reportsToId: null, isActive: true },
  { id: "manager", name: "Manager", role: "SALES_MANAGER", orgRole: "MANAGER", department: "MARKETING", reportsToId: "founder", isActive: true },
  { id: "exec1", name: "Executive 1", role: "SALES_STAFF", orgRole: "EXECUTIVE", department: "MARKETING", reportsToId: "manager", isActive: true },
  { id: "exec2", name: "Executive 2", role: "SALES_STAFF", orgRole: "EXECUTIVE", department: "MARKETING", reportsToId: "manager", isActive: true },
  { id: "ae1", name: "Assistant 1", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", department: "MARKETING", reportsToId: "exec1", isActive: true },
  { id: "accounts", name: "Accounts", role: "SALES_STAFF", orgRole: "EXECUTIVE", department: "ACCOUNTS", reportsToId: "founder", isActive: true },
  { id: "inactive", name: "Inactive", role: "FOUNDER_ADMIN", orgRole: "CEO", department: null, reportsToId: null, isActive: false },
];

test("private work invalidations go only to owners, their reporting chain and active leadership", () => {
  assert.deepEqual(new Set(realtimeAudience(["ae1"], members)), new Set(["ae1", "exec1", "manager", "founder"]));
  assert(!realtimeAudience(["exec1"], members).includes("ae1"), "Lower staff never receive their superior's work events");
  assert(!realtimeAudience(["ae1"], members).includes("exec2"));
  assert(realtimeAudience(["exec1", "exec2"], members).includes("exec2"), "Reassignment refreshes the new owner too");
  const cyclic = members.map(member => member.id === "manager" ? { ...member, reportsToId: "ae1" } : member);
  assert(realtimeAudience(["ae1"], cyclic).length <= members.length, "Corrupt reporting cycles terminate");
});

test("chat invalidation follows actual department/personal membership", () => {
  assert.deepEqual(new Set(chatAudience("personal:exec1:exec2", members)), new Set(["exec1", "exec2"]));
  const group = chatAudience("department:MARKETING", members);
  assert(group.includes("founder"));
  assert(!group.includes("accounts"));
  assert(!group.includes("inactive"));
});

test("owner extraction collects new and linked owners without treating record IDs as members", () => {
  assert.deepEqual([...responseOwners({ record: { id: "private-record", assignedToId: "exec1", company: { assignedStaffId: "exec2" } }, message: "private content" })].sort(), ["exec1", "exec2"]);
});

test("short-lived realtime credentials are audience-bound and cannot be forged with another secret", async () => {
  const saved = process.env.REALTIME_SECRET;
  process.env.REALTIME_SECRET = "test-realtime-secret-at-least-32-characters";
  try {
    const token = await signRealtimeToken("exec1");
    assert.equal((await verifyRealtimeToken(token)).userId, "exec1");
    const bad = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject("exec1").setIssuer("oits-crm").setAudience("wrong-service").setExpirationTime("5m").sign(realtimeKey());
    await assert.rejects(verifyRealtimeToken(bad));
    const expired = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject("exec1").setIssuer("oits-crm").setAudience("oits-realtime").setExpirationTime(1).sign(realtimeKey());
    await assert.rejects(verifyRealtimeToken(expired));
    process.env.REALTIME_SECRET = "different-secret-at-least-32-characters";
    await assert.rejects(verifyRealtimeToken(token));
  } finally { if (saved === undefined) delete process.env.REALTIME_SECRET; else process.env.REALTIME_SECRET = saved; }
});

test("local realtime sessions fall back to polling if the relay is offline", async t => {
  const settings = { NODE_ENV: "development", NEXT_PUBLIC_REALTIME_URL: "http://localhost:4001",
    REALTIME_SECRET: "test-realtime-secret-at-least-32-characters" };
  const previous = Object.keys(settings).map(key => [key, process.env[key]] as const);
  const originalFindUser = prisma.user.findUnique;
  Object.assign(process.env, settings);
  Object.assign(prisma.user, { findUnique: async () => ({ id: "exec1", isActive: true }) });
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    Object.assign(prisma.user, { findUnique: originalFindUser });
  });

  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const token = await signSessionToken({ sub: "exec1", role: "SALES_STAFF", name: "Executive 1", email: "test@example.invalid" });
  const call = () => workAsyncStorage.run({ route: "/api/realtime/session" }, () => workUnitAsyncStorage.run({
    type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined },
  }, realtimeSession));

  const probe = t.mock.method(globalThis, "fetch", async () => { throw new Error("Relay offline"); });
  assert.deepEqual(await (await call()).json(), { enabled: false });
  assert.equal(String(probe.mock.calls[0].arguments[0]), "http://localhost:4001/health");
  probe.mock.mockImplementation(async () => new Response("ok"));
  const session = await (await call()).json();
  assert.equal(session.enabled, true);
  assert.equal((await verifyRealtimeToken(session.token)).userId, "exec1");
});

test("committed changes publish scoped invalidations; forbidden writes and relay failures preserve API semantics", async t => {
  const saved = { url: process.env.REALTIME_PUBLISH_URL, secret: process.env.REALTIME_SECRET };
  process.env.REALTIME_PUBLISH_URL = "https://realtime.test";
  process.env.REALTIME_SECRET = "test-realtime-secret-at-least-32-characters";
  t.after(() => {
    if (saved.url === undefined) delete process.env.REALTIME_PUBLISH_URL; else process.env.REALTIME_PUBLISH_URL = saved.url;
    if (saved.secret === undefined) delete process.env.REALTIME_SECRET; else process.env.REALTIME_SECRET = saved.secret;
  });
  const original = prisma.user.findMany;
  Object.assign(prisma.user, { findMany: async () => members });
  t.after(() => { Object.assign(prisma.user, { findMany: original }); });
  let savedWrite = false;
  let event: { topics: string[]; userIds: string[] } | undefined;
  const outgoing = t.mock.method(globalThis, "fetch", async (_url: string | URL | Request, init?: RequestInit) => {
    assert(savedWrite, "Publish happens after a successful handler");
    event = JSON.parse(String(init?.body));
    return new Response(null, { status: 202 });
  });
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const token = await signSessionToken({ sub: "exec1", role: "SALES_STAFF", name: "Executive 1", email: "test@example.invalid" });
  const call = (callback: () => Promise<Response>) => workAsyncStorage.run({ route: "/api/tasks" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, callback));
  const handler = withRealtime("tasks", async () => { savedWrite = true; return Response.json({ task: { assigneeId: "ae1", privateTitle: "Never broadcast this" } }, { status: 201 }); });
  assert.equal((await call(handler)).status, 201);
  assert.deepEqual(event?.topics, ["tasks"]);
  assert.deepEqual(new Set(event?.userIds), new Set(["ae1", "exec1", "manager", "founder"]));
  assert(!JSON.stringify(event).includes("Never broadcast this"));
  const forbidden = withRealtime("tasks", async () => Response.json({ error: "Forbidden" }, { status: 403 }));
  assert.equal((await call(forbidden)).status, 403);
  assert.equal(outgoing.mock.callCount(), 1);
  outgoing.mock.mockImplementation(async () => { throw new Error("relay offline"); });
  t.mock.method(console, "warn", () => {});
  assert.equal((await call(handler)).status, 201, "Saved work remains successful if the relay fails");
});


test("general CRM data sync is less frequent than priority chat and notification updates", () => {
  assert.equal(dueRefresh(15_000, 0, 0, false), null);
  assert.equal(dueRefresh(30_000, 0, 0, false), "priority");
  assert.equal(dueRefresh(60_000, 0, 30_000, false), "priority");
  assert.equal(dueRefresh(120_000, 0, 90_000, false), "all");
  assert.equal(dueRefresh(30_000, 0, 0, true), null);
  assert.equal(dueRefresh(120_000, 0, 0, true), "priority");
  assert.equal(dueRefresh(300_000, 0, 240_000, true), "all");
});
