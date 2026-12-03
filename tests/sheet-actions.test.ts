import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { PATCH, DELETE } from "../src/app/api/sheets/[id]/route";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("GM edits and deletes sheets only in the reporting team and invalidates an old sync lease", async t => {
  let actor = { id: "gm", name: "GM", email: "gm@example.invalid", role: "SALES_STAFF", orgRole: "GENERAL_MANAGER", isActive: true };
  const nodes = [
    actor, { ...actor, id: "executive", orgRole: "EXECUTIVE", reportsToId: "gm" },
    { ...actor, id: "outsider", orgRole: "EXECUTIVE", reportsToId: "other-gm" },
  ];
  let connection: { id: string; ownerId: string; spreadsheetId: string; lockToken: string | null; enabled: boolean } | null = {
    id: "sheet", ownerId: "executive", spreadsheetId: "old-sheet-id-123456789012345", lockToken: "running-sync", enabled: true,
  };
  let categoryResets = 0;
  let locks = 0;
  function stub(target: object, key: string, value: unknown) {
    const original = Reflect.get(target, key);
    Reflect.set(target, key, value);
    t.after(() => { Reflect.set(target, key, original); });
  }
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => nodes);
  const tx = {
    $queryRaw: async () => { locks++; return []; },
    googleSheetConnection: {
      findFirst: async ({ where }: { where: { ownerId: { in: string[] } } }) =>
        connection && where.ownerId.in.includes(connection.ownerId) ? connection : null,
      update: async ({ data }: { data: Partial<NonNullable<typeof connection>> }) => { connection = { ...connection!, ...data }; },
      delete: async () => { connection = null; },
    },
    googleSheetCategory: { deleteMany: async () => { categoryResets++; } },
  };
  stub(prisma, "$transaction", async (callback: (db: typeof tx) => Promise<unknown>) => callback(tx));
  const call = async (remove = false, spreadsheet = "https://docs.google.com/spreadsheets/d/new-sheet-id-123456789012345/edit") => {
    const token = await signSessionToken({ ...actor, sub: actor.id, role: "SALES_STAFF" });
    return workAsyncStorage.run({ route: "/api/sheets/[id]" }, () =>
      workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: {
        get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined,
      } }, () => (remove ? DELETE : PATCH)(new Request("http://localhost/api/sheets/sheet", {
        method: remove ? "DELETE" : "PATCH", ...(remove ? {} : { body: JSON.stringify({ spreadsheet }) }),
      }), { params: Promise.resolve({ id: "sheet" }) })));
  };
  actor = { ...actor, orgRole: "EXECUTIVE" };
  assert.equal((await call()).status, 403);
  assert.equal((await call(true)).status, 403);
  actor = { ...actor, orgRole: "GENERAL_MANAGER" };
  connection!.ownerId = "outsider";
  assert.equal((await call()).status, 404);
  assert.equal((await call(true)).status, 404);
  connection!.ownerId = "executive";
  assert.equal((await call(false, "invalid url")).status, 400);
  assert.equal((await call()).status, 200);
  assert.equal(connection!.spreadsheetId, "new-sheet-id-123456789012345");
  assert.equal(connection!.lockToken, null);
  assert.equal(connection!.enabled, false);
  assert.equal(categoryResets, 1);
  assert.equal((await call()).status, 200);
  assert.equal(categoryResets, 1);
  assert.equal((await call(true)).status, 200);
  assert.equal(connection, null);
  assert(locks >= 5);
});
