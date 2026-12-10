import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { GET } from "../src/app/api/enquiries/route";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("active Enquiry lists hide direct and handoff conversions while history and team scope remain available", async t => {
  const user = { id: "exec", name: "Executive", email: "exec@example.com", role: "SALES_STAFF" as const, isActive: true };
  const stub = (target: object, key: string, value: unknown) => {
    const old = Reflect.get(target, key); Reflect.set(target, key, value);
    t.after(() => { Reflect.set(target, key, old); });
  };
  stub(prisma.user, "findUnique", async () => user);
  const rows = [
    { id: "waiting", ownerId: "exec", stage: "WON", client: null, handoffs: [] },
    { id: "negotiating", ownerId: "exec", stage: "NEGOTIATION", client: null, handoffs: [] },
    { id: "first-client", ownerId: "exec", stage: "WON", client: { id: "client-1" }, handoffs: [] },
    { id: "repeat-client", ownerId: "exec", stage: "WON", client: null, handoffs: [{ client: { id: "client-1" } }] },
    { id: "other-team", ownerId: "peer", stage: "WON", client: null, handoffs: [] },
  ];
  stub(prisma.enquiry, "findMany", async ({ where }: { where: { AND: { ownerId: { in: string[] } }[]; stage?: string; client?: null; handoffs?: { none: object } } }) => {
    assert.deepEqual(where.AND[0].ownerId, { in: ["exec"] });
    return rows.filter(row => row.ownerId === "exec" && (!where.stage || row.stage === where.stage)
      && (where.client !== null || !row.client) && (!where.handoffs || row.handoffs.length === 0));
  });
  const token = await signSessionToken({ ...user, sub: user.id });
  const call = (query: string) => workAsyncStorage.run({ route: "/api/enquiries" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (key: string) => key === SESSION_COOKIE_NAME ? { value: token } : undefined } }, () => GET(new Request(`http://localhost/api/enquiries${query}`))));
  const active = await call("?unconverted=true");
  assert.equal(active.status, 200);
  assert.deepEqual((await active.json()).enquiries.map((row: { id: string }) => row.id), ["waiting", "negotiating"]);
  const won = await call("?unconverted=true&stage=WON");
  assert.deepEqual((await won.json()).enquiries.map((row: { id: string }) => row.id), ["waiting"]);
  const history = await call("");
  assert.equal((await history.json()).enquiries.length, 4);
});
