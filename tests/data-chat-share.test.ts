import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { dataChatShareBody } from "../src/lib/data-chat-share";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { POST } from "../src/app/api/data/[id]/share-chat/route";

test("Data shares put the primary contact first and omit unrelated payload fields", () => {
  const body = dataChatShareBody({ id: "data-1", company: { name: "Sivan", city: "Salem" }, payload: {
    contacts: [{ name: "Contact One", phone: "04272223333" }, { name: "Contact Two", email: "two@example.com" }],
    primaryContactIndex: 1, service: "Ad film", quotedAmount: 0, status: "HOT", remark: "Call tomorrow", privateMetadata: "NEVER SHARE",
  } });
  assert(body.includes("Contact: Contact Two"));
  assert(body.includes("Contact 2: Contact One"));
  assert(body.includes("Phone: 04272223333"));
  assert(body.includes("Quote amount: 0"));
  assert(body.includes("Remark: Call tomorrow"));
  assert(!body.includes("NEVER SHARE"));
});

test("Data shares handle legacy or missing contacts and stay within chat limits", () => {
  assert(dataChatShareBody({ id: "x", company: { name: "Legacy" }, payload: { contact: { name: "Legacy Contact" } } }).includes("Contact: Legacy Contact"));
  assert.doesNotThrow(() => dataChatShareBody({ id: "x", company: { name: "Empty" }, payload: null }));
  const body = dataChatShareBody({ id: "x", company: { name: "Name", address: "a".repeat(2000) }, payload: {
    contacts: Array.from({ length: 20 }, (_, index) => ({ name: `Contact ${index}`, jobTitle: "r".repeat(120), email: `${"x".repeat(100)}@example.com` })),
    remark: "r".repeat(4000), service: "s".repeat(4000), agreedScope: "a".repeat(4000),
  } });
  assert(body.length <= 4000);
  assert(body.includes("Additional contacts: 17"));
});

test("Sharing enforces record scope, group membership, authentication and retry deduplication", async t => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const actor = { id: "exec", name: "Executive", role: "SALES_STAFF" as const, orgRole: "EXECUTIVE" as const, department: "MARKETING" as const, reportsToId: null, isActive: true };
  const record = { id: "data-1", company: { name: "Saved company" }, payload: { service: "Films" } };
  let signedIn = true, visible = true, writes = 0;
  let saved: Record<string, unknown> | null = null;
  const stub = (target: object, key: string, value: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, value);
    t.after(() => Reflect.set(target, key, original));
  };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => [actor]);
  stub(prisma.dataRecord, "findFirst", async ({ where }: { where: { ownerId: { in: string[] }; company: unknown } }) => {
    assert.deepEqual(where.ownerId.in, [actor.id]);
    assert(where.company, "Sheet ownership scope must also be checked");
    return visible ? record : null;
  });
  stub(prisma.chatMessage, "findUnique", async () => saved);
  stub(prisma.chatMessage, "create", async ({ data }: { data: Record<string, unknown> }) => { writes++; saved = data; return data; });
  const input = { channel: "department:MARKETING", messageId: "00000000-0000-4000-8000-000000000001" };
  async function call(body = input) {
    const token = await signSessionToken({ sub: actor.id, role: actor.role, name: actor.name, email: "test@example.invalid" });
    return workAsyncStorage.run({ route: "/api/data/data-1/share-chat" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: {
      get: (name: string) => signedIn && name === SESSION_COOKIE_NAME ? { value: token } : undefined,
    } }, () => POST(new Request("http://localhost/api/data/data-1/share-chat", { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id: record.id }) })));
  }
  assert.equal((await call({ ...input, channel: "department:ACCOUNTS" })).status, 404);
  assert.equal((await call({ ...input, channel: "personal:exec:other" })).status, 400);
  visible = false;
  assert.equal((await call()).status, 404);
  assert.equal(writes, 0);
  visible = true;
  assert.equal((await call()).status, 201);
  assert.equal((await call()).status, 200);
  assert.equal(writes, 1);
  signedIn = false;
  assert.equal((await call()).status, 401);
});
