import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { GET as verify, POST as webhook } from "../src/app/api/webhooks/whatsapp/route";
import { POST as send } from "../src/app/api/whatsapp/conversations/[id]/messages/route";
import { GET as connections } from "../src/app/api/whatsapp/connections/route";
import { POST as startChat } from "../src/app/api/whatsapp/conversations/route";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/session-token";
import { canApplyStatus, consentKeyword, customerWindow, sendRestriction } from "../src/lib/whatsapp/rules";
import { metaMessagePayload, metaRegistration } from "../src/lib/whatsapp/meta";

const now = new Date("2026-12-16T10:00:00Z");
const day = 86400000;
const approved = { approvalState: "APPROVED", isSendable: true, category: "UTILITY" };

test("free-form replies are allowed strictly until 24 hours after the last inbound message", () => {
  assert(customerWindow(new Date(+now - day + 1), now).open);
  assert(!customerWindow(new Date(+now - day), now).open);
  assert(!customerWindow(new Date(+now + 1), now).open);
  assert(!customerWindow(null, now).open);
  const customer = { optedOut: false, lastCustomerMessageAt: now, optInAt: null, optInScope: null };
  for (const type of ["TEXT", "IMAGE", "DOCUMENT"] as const) {
    assert.equal(sendRestriction(customer, type, null, now), null);
    assert.equal(sendRestriction({ ...customer, lastCustomerMessageAt: null }, type, null, now)?.status, 422);
    assert.equal(sendRestriction({ ...customer, optedOut: true }, type, null, now)?.status, 403);
  }
});

test("closed windows require in-scope consent and an approved template", () => {
  const customer = { optedOut: false, lastCustomerMessageAt: null, optInAt: now, optInScope: "UTILITY" };
  assert.equal(sendRestriction(customer, "TEMPLATE", approved, now), null);
  assert.equal(sendRestriction(customer, "TEMPLATE", { ...approved, approvalState: "PENDING" }, now)?.status, 422);
  assert.equal(sendRestriction(customer, "TEMPLATE", { ...approved, isSendable: false }, now)?.status, 422);
  assert.equal(sendRestriction(customer, "TEMPLATE", { ...approved, category: "MARKETING" }, now)?.status, 403);
  assert.equal(sendRestriction({ ...customer, optInAt: null }, "TEMPLATE", approved, now)?.status, 403);
  assert.equal(sendRestriction({ ...customer, optedOut: true }, "TEMPLATE", approved, now)?.status, 403);
});

test("delivery states advance monotonically with a provider-time guard", () => {
  const later = new Date(+now + 1000);
  for (const [from, to] of [["QUEUED", "SENT"], ["SENT", "DELIVERED"], ["DELIVERED", "READ"], ["SENT", "FAILED"]] as const) {
    assert(canApplyStatus(from, now, to, later));
  }
  assert(!canApplyStatus("READ", now, "DELIVERED", later));
  assert(!canApplyStatus("DELIVERED", now, "SENT", later));
  assert(!canApplyStatus("DELIVERED", now, "FAILED", later));
  assert(!canApplyStatus("SENT", later, "READ", now));
  assert(!canApplyStatus("FAILED", now, "DELIVERED", later));
  assert(canApplyStatus("FAILED", null, "READ", later, true));
});

test("consent keywords are standalone, case insensitive and trimmed", () => {
  for (const word of ["STOP", "unsubscribe", "Cancel", "END", " quit "]) assert.equal(consentKeyword(word), "OUT");
  for (const word of ["START", "subscribe", " UnStop "]) assert.equal(consentKeyword(word), "IN");
  for (const word of ["do not stop", "STOP!", "starting", "unsubscribed", ""]) assert.equal(consentKeyword(word), null);
});

test("GET verifies subscription mode, configured token and challenge", async t => {
  const original = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = "verify-fixture";
  t.after(() => { if (original === undefined) delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN; else process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = original; });
  const request = (mode: string, token: string, challenge: string) =>
    new Request(`https://crm.test/api/webhooks/whatsapp?${new URLSearchParams({
      "hub.mode": mode, "hub.verify_token": token, "hub.challenge": challenge,
    })}`);
  const response = await verify(request("subscribe", "verify-fixture", "123456"));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "123456");
  assert.equal((await verify(request("unsubscribe", "verify-fixture", "123"))).status, 403);
  assert.equal((await verify(request("subscribe", "wrong", "123"))).status, 403);
  assert.equal((await verify(request("subscribe", "verify-fixture", ""))).status, 403);
});

test("POST authenticates the exact raw bytes before accepting Meta JSON", async t => {
  const original = process.env.WHATSAPP_APP_SECRET;
  process.env.WHATSAPP_APP_SECRET = "app-secret-fixture";
  t.after(() => { if (original === undefined) delete process.env.WHATSAPP_APP_SECRET; else process.env.WHATSAPP_APP_SECRET = original; });
  const body = '{ "object": "whatsapp_business_account", "entry": [] }\n';
  const signature = (raw: string) => "sha256=" + createHmac("sha256", "app-secret-fixture").update(raw).digest("hex");
  const request = (raw: string, header?: string) => new Request("https://crm.test/api/webhooks/whatsapp", {
    method: "POST", body: raw, headers: header ? { "X-Hub-Signature-256": header } : {},
  });
  assert.equal((await webhook(request(body, signature(body)))).status, 200);
  assert.equal((await webhook(request(body.trim(), signature(body)))).status, 401);
  assert.equal((await webhook(request(body))).status, 401);
  assert.equal((await webhook(request("{invalid", signature("{invalid")))).status, 400);
});

test("Meta credential registrations bind the phone and business account to exactly one workspace", t => {
  const previous = process.env.WHATSAPP_META_CONNECTIONS;
  t.after(() => {
    if (previous === undefined) delete process.env.WHATSAPP_META_CONNECTIONS;
    else process.env.WHATSAPP_META_CONNECTIONS = previous;
  });
  const entry = { organizationId: "org-a", accountId: "123", phoneNumberId: "456", secretRef: "WHATSAPP_TEST_ACCESS_TOKEN" };
  process.env.WHATSAPP_META_CONNECTIONS = JSON.stringify([entry]);
  assert.deepEqual(metaRegistration("org-a", "123", "456"), entry);
  assert.throws(() => metaRegistration("org-b", "123", "456"), /provision/);
  assert.throws(() => metaRegistration("org-a", "321", "456"), /provision/);
  process.env.WHATSAPP_META_CONNECTIONS = JSON.stringify([entry, { ...entry, organizationId: "org-b" }]);
  assert.throws(() => metaRegistration("org-a", "123", "456"), /provision/);
});

test("local Sandbox chat setup is limited to development and reuses the workspace connection", async t => {
  const org = "local-sandbox-fixture";
  const user = { id: "gm", organizationId: org, name: "GM", email: "gm@example.invalid", role: "SALES_STAFF" as const,
    isActive: true, orgRole: "GENERAL_MANAGER" };
  let connection: Record<string, unknown> | undefined;
  let created = 0;
  const tx = {
    $queryRaw: async () => [{ id: org }],
    whatsAppConnection: {
      findUnique: async ({ where }: { where: { organizationId: string; provider_phoneNumberId: { provider: string; phoneNumberId: string } } }) => {
        assert.equal(where.organizationId, org);
        assert.deepEqual(where.provider_phoneNumberId, { provider: "SANDBOX", phoneNumberId: `sandbox:${org}:local-test` });
        return connection;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        assert.equal(data.provider, "SANDBOX");
        assert.equal(data.organizationId, org);
        created++;
        return connection = { ...data, id: "test-line" };
      },
    },
    whatsAppConversation: { findUnique: async () => ({ id: "test-chat" }) },
    whatsAppAuditLog: { create: async () => ({}) },
  };
  const originalEnv = process.env.NODE_ENV;
  const originalJwtSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "sandbox-test-fixture-secret";
  t.after(() => {
    if (originalEnv === undefined) Reflect.deleteProperty(process.env, "NODE_ENV");
    else Object.assign(process.env, { NODE_ENV: originalEnv });
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  });
  const originalUser = prisma.user.findUnique;
  const originalTransaction = prisma.$transaction;
  Object.assign(prisma.user, { findUnique: async () => user });
  Object.assign(prisma, { $transaction: async (work: (db: typeof tx) => unknown) => work(tx) });
  t.after(() => {
    Object.assign(prisma.user, { findUnique: originalUser });
    Object.assign(prisma, { $transaction: originalTransaction });
  });

  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const token = await signSessionToken({ sub: user.id, role: user.role, name: user.name, email: user.email });
  const post = () => workAsyncStorage.run({ route: "/api/whatsapp/conversations" }, () =>
    workUnitAsyncStorage.run({ type: "request", phase: "render",
      cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } },
    () => startChat(new Request("https://crm.test/api/whatsapp/conversations", {
      method: "POST", body: JSON.stringify({ localSandbox: true, phone: "+12025550101" }),
    }))));

  Object.assign(process.env, { NODE_ENV: "production" });
  assert.equal((await post()).status, 403);
  Object.assign(process.env, { NODE_ENV: "development" });
  user.orgRole = "EXECUTIVE";
  assert.equal((await post()).status, 403);
  user.orgRole = "GENERAL_MANAGER";
  const response = await post();
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { conversation: { id: "test-chat" } });
  assert.equal((await post()).status, 201);
  assert.equal(created, 1);
});

test("authenticated message route deduplicates retries, blocks opt-outs and enforces approved templates", async t => {
  const org = "inbox-fixture";
  const user = { id: "staff", organizationId: org, name: "Staff", email: "staff@example.invalid", role: "SALES_STAFF" as const, isActive: true };
  const convo = { id: "thread", organizationId: org, connectionId: "line", providerSenderId: "919876543210",
    optedOut: false, optInAt: new Date(), optInScope: "UTILITY", lastCustomerMessageAt: null as Date | null,
    companyId: null, contactId: null, enquiryId: null };
  let template = { ...approved, name: "hello", language: "en_US", body: "Hello" };
  const rows = new Map<string, Record<string, unknown>>();
  const line = { id: "line", connectionState: "CONNECTED", provider: "SANDBOX" };
  const threadWrites: Record<string, unknown>[] = [];
  let createCount = 0;
  const tx = {
    $queryRaw: async () => [{ id: org }],
    whatsAppConversation: {
      findUnique: async ({ where }: { where: { id: string; organizationId: string } }) =>
        where.id === convo.id && where.organizationId === convo.organizationId ? convo : null,
      update: async ({ data }: { data: Record<string, unknown> }) => { threadWrites.push(data); },
    },
    whatsAppConnection: { findUniqueOrThrow: async () => line },
    whatsAppTemplate: { findFirst: async () => template },
    whatsAppAuditLog: { create: async () => ({}) },
    whatsAppMessage: {
      findUnique: async ({ where, include }: { where: {
        id?: string; status?: string; organizationId_clientRequestId?: { clientRequestId: string };
      }; include?: unknown }) => {
        if (where.organizationId_clientRequestId) return rows.get(where.organizationId_clientRequestId.clientRequestId);
        const row = [...rows.values()].find(candidate => candidate.id === where.id && (!where.status || candidate.status === where.status));
        return row && (include ? { ...row, connection: line, conversation: convo } : row);
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = [...rows.values()].find(candidate => candidate.id === where.id);
        assert(row);
        Object.assign(row, data);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id: string; status: string; dispatchStartedAt: Date }; data: Record<string, unknown> }) => {
        const row = [...rows.values()].find(candidate => candidate.id === where.id && candidate.status === where.status &&
          candidate.dispatchStartedAt === where.dispatchStartedAt);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
      create: async ({ data }: { data: { clientRequestId: string } }) => {
        const message = { ...data, id: `message-${++createCount}`, status: "QUEUED", occurredAt: new Date() };
        rows.set(data.clientRequestId, message);
        return message;
      },
    },
  };
  const originalUser = prisma.user.findUnique;
  const originalTransaction = prisma.$transaction;
  const originalFind = prisma.whatsAppMessage.findUnique;
  Object.assign(prisma.user, { findUnique: async () => user });
  Object.assign(prisma, { $transaction: async (work: (db: typeof tx) => unknown) => work(tx) });
  Object.assign(prisma.whatsAppMessage, { findUnique: tx.whatsAppMessage.findUnique });
  t.after(() => {
    Object.assign(prisma.user, { findUnique: originalUser });
    Object.assign(prisma, { $transaction: originalTransaction });
    Object.assign(prisma.whatsAppMessage, { findUnique: originalFind });
  });

  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const token = await signSessionToken({ sub: user.id, role: user.role, name: user.name, email: user.email });
  const call = (handler: () => Promise<Response>) => workAsyncStorage.run({ route: "/api/whatsapp" }, () =>
    workUnitAsyncStorage.run({ type: "request", phase: "render",
      cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, handler));
  const post = (body: unknown, id = convo.id) => call(() => send(new Request("https://crm.test/api/whatsapp", {
    method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
  }), { params: Promise.resolve({ id }) }));

  const freeForm = { messageType: "TEXT", body: "Hello", clientRequestId: randomUUID() };
  assert.equal((await post(freeForm)).status, 422);
  assert.equal((await post(freeForm, "foreign-thread")).status, 404);
  convo.lastCustomerMessageAt = new Date();
  const first = await post(freeForm);
  assert.equal(first.status, 201);
  assert.equal((await first.json()).message.status, "SENT");
  assert.match(String(rows.get(freeForm.clientRequestId)?.externalMessageId), /^sandbox:/);
  convo.optedOut = true;
  const duplicate = await post(freeForm);
  assert.equal(duplicate.status, 200);
  assert.equal((await duplicate.json()).message.id, "message-1");
  assert.equal((await post({ ...freeForm, clientRequestId: randomUUID() })).status, 403);
  convo.optedOut = false;
  convo.lastCustomerMessageAt = null;
  const templated = { messageType: "TEMPLATE", templateName: "hello", templateLanguage: "en_US", clientRequestId: randomUUID() };
  template = { ...template, approvalState: "PENDING" };
  assert.equal((await post(templated)).status, 422);
  template = { ...template, approvalState: "APPROVED" };
  assert.equal((await post(templated)).status, 201);
  assert.equal(createCount, 2);
  assert(threadWrites.every(data => !("lastCustomerMessageAt" in data)));
  assert.equal((await call(() => connections(new Request("https://crm.test/api/whatsapp/connections")))).status, 403);
});

test("Meta Cloud payloads carry the durable message ID for callback correlation", () => {
  const base = { id: "outbox-id", toPhone: "919876543210", body: "Hello", templateName: "hello", templateLanguage: "en_US",
    mediaUrl: "https://files.example.invalid/file.pdf", mediaFilename: "file.pdf" };
  const payload = metaMessagePayload({ ...base, messageType: "DOCUMENT" } as Parameters<typeof metaMessagePayload>[0]);
  assert.equal(payload.biz_opaque_callback_data, "outbox-id");
  assert("document" in payload);
  assert.deepEqual(payload.document, { link: base.mediaUrl, caption: "Hello", filename: "file.pdf" });
});

test("PostgreSQL update is repeatable, preserves historical messages and enforces tenant foreign keys and idempotency", async () => {
  const db = new PGlite();
  try {
    await db.exec(await readFile("tests/fixtures/pre-organization-schema.sql", "utf8"));
    const organizations = await readFile("prisma/updates/20261209_organizations.sql", "utf8");
    const migration = await readFile("prisma/updates/20261216_whatsapp_inbox.sql", "utf8");
    await db.exec(organizations);
    await db.exec(`INSERT INTO "WhatsAppMessage" (id, "toPhone", body, direction, "updatedAt")
      VALUES ('legacy', '919876543210', 'Historic', 'INBOUND', CURRENT_TIMESTAMP);`);
    await db.exec(migration);
    await db.exec(migration);
    assert.deepEqual((await db.query(`SELECT direction, body, "connectionId" FROM "WhatsAppMessage" WHERE id='legacy'`)).rows,
      [{ direction: "INBOUND", body: "Historic", connectionId: null }]);
    await db.exec(`
      INSERT INTO "Organization" (id, name) VALUES ('wa-a', 'A'), ('wa-b', 'B');
      INSERT INTO "User" (id, name, email, "organizationId", "passwordHash", "updatedAt")
        VALUES ('wa-user-b', 'B', 'wa-b@example.invalid', 'wa-b', 'hash', NOW());
      INSERT INTO "WhatsAppConnection" (id, "organizationId", provider, "accountId", "phoneNumberId", "displayPhone", "updatedAt")
        VALUES ('wa-line-a', 'wa-a', 'META_CLOUD', 'account', 'line', 'Phone', NOW()),
        ('wa-line-b', 'wa-b', 'META_CLOUD', 'account-b', 'line-b', 'Phone', NOW());
      INSERT INTO "WhatsAppConversation" (id, "organizationId", "connectionId", "providerSenderId", phone)
        VALUES ('wa-thread-a', 'wa-a', 'wa-line-a', 'customer', '919876543210'),
        ('wa-thread-b', 'wa-b', 'wa-line-b', 'customer', '919876543210');
      INSERT INTO "WhatsAppMessage" (id, "organizationId", "connectionId", "conversationId", "clientRequestId", "toPhone", body, "updatedAt")
        VALUES ('wa-msg-a', 'wa-a', 'wa-line-a', 'wa-thread-a', 'same', '919876543210', 'A', NOW()),
        ('wa-msg-b', 'wa-b', 'wa-line-b', 'wa-thread-b', 'same', '919876543210', 'B', NOW());
    `);
    await assert.rejects(db.exec(`UPDATE "WhatsAppConversation" SET "ownerId"='wa-user-b' WHERE id='wa-thread-a'`), /CRM_CROSS_COMPANY_REFERENCE/);
    await assert.rejects(db.exec(`UPDATE "WhatsAppConversation" SET "connectionId"='wa-line-b' WHERE id='wa-thread-a'`), /foreign key/);
    await assert.rejects(db.exec(`UPDATE "WhatsAppMessage" SET "conversationId"='wa-thread-b' WHERE id='wa-msg-a'`), /foreign key/);
    await assert.rejects(db.exec(`INSERT INTO "WhatsAppMessage" (id, "organizationId", "connectionId", "conversationId", "clientRequestId", "toPhone", body, "updatedAt")
      VALUES ('dupe', 'wa-a', 'wa-line-a', 'wa-thread-a', 'same', '919876543210', 'Duplicate', NOW());`), /unique constraint/);
    assert.deepEqual((await db.query(`SELECT crm_whatsapp_phone('098765 43210') AS domestic,
      crm_whatsapp_phone('+91 98765-43210') AS international`)).rows,
    [{ domestic: "919876543210", international: "919876543210" }]);
    const before = (await db.query(`SELECT "storageUsedBytes" FROM "Organization" WHERE id='wa-a'`)).rows;
    await db.exec(organizations);
    assert.deepEqual((await db.query(`SELECT "storageUsedBytes" FROM "Organization" WHERE id='wa-a'`)).rows, before);
  } finally { await db.close(); }
});
