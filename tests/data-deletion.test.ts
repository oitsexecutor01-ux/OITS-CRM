import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/auth";
import { DELETE as deleteAll } from "../src/app/api/data/route";
import { DELETE as deleteFolders } from "../src/app/api/data/folders/route";
import type { OrgNode } from "../src/lib/organization";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("Data deletion requires confirmation and scopes all records/folders to the reporting branch atomically", async t => {
  const users: OrgNode[] = [
    { id: "manager", role: "SALES_MANAGER", orgRole: "MANAGER", isActive: true },
    { id: "exec", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "junior", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec", isActive: true },
    { id: "peer", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
  ];
  let viewer = users[1];
  let signedIn = true, writes = 0, locked = false, failFolderDelete = false;
  let folders = [
    { id: "own", ownerId: "exec" }, { id: "child", ownerId: "junior" }, { id: "peer-folder", ownerId: "peer" },
  ];
  let records = [
    { id: "r1", ownerId: "exec", folderId: "own" },
    { id: "r2", ownerId: "junior", folderId: "child" },
    { id: "r3", ownerId: "peer", folderId: "peer-folder" },
    { id: "legacy", ownerId: "exec", folderId: null },
  ];
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => Reflect.set(target, key, original));
  };
  type OwnerScope = { in: string[] } | undefined;
  const allowed = (ownerId: string, scope: OwnerScope) => !scope || scope.in.includes(ownerId);
  stub(prisma.user, "findUnique", async () => viewer);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma, "$transaction", async (run: (db: typeof prisma) => Promise<unknown>) => {
    const beforeRecords = [...records], beforeFolders = [...folders]; locked = false;
    try { return await run(prisma); }
    catch (error) { records = beforeRecords; folders = beforeFolders; throw error; }
  });
  stub(prisma, "$queryRaw", async () => { locked = true; return []; });
  stub(prisma.dataFolder, "findMany", async ({ where }: { where: { id: { in: string[] }; ownerId: OwnerScope } }) =>
    folders.filter(folder => where.id.in.includes(folder.id) && allowed(folder.ownerId, where.ownerId)));
  stub(prisma.dataRecord, "deleteMany", async ({ where }: { where: { ownerId: OwnerScope; company: unknown; folderId?: { in: string[] } } }) => {
    assert(locked, "Bulk imports and deletion use the same transaction lock");
    assert(where.company, "Company access restrictions remain applied");
    writes++;
    const oldCount = records.length;
    records = records.filter(record => !(allowed(record.ownerId, where.ownerId) && (!where.folderId || !!record.folderId && where.folderId.in.includes(record.folderId))));
    return { count: oldCount - records.length };
  });
  stub(prisma.dataFolder, "deleteMany", async ({ where }: { where: { id: { in: string[] }; ownerId: OwnerScope } }) => {
    if (failFolderDelete) throw new Error("Simulated delete failure");
    const oldCount = folders.length;
    folders = folders.filter(folder => !(where.id.in.includes(folder.id) && allowed(folder.ownerId, where.ownerId)));
    return { count: oldCount - folders.length };
  });
  for (const model of [prisma.company, prisma.contact, prisma.lead]) {
    stub(model, "deleteMany", async () => { throw new Error("Existing CRM entities must be preserved"); });
  }
  async function call(handler: (request: Request) => Promise<Response>, body: unknown) {
    const token = await signSessionToken({ sub: viewer.id, name: "Test", email: "test@example.invalid", role: viewer.role });
    return workAsyncStorage.run({ route: "/api/data" }, () => workUnitAsyncStorage.run({
      type: "request", phase: "render", cookies: { get: (name: string) => signedIn && name === SESSION_COOKIE_NAME ? { value: token } : undefined },
    }, () => handler(new Request("http://localhost/api/data?search=ignored&folderId=ignored", { method: "DELETE", body: JSON.stringify(body) }))));
  }
  for (const body of [{}, { confirm: false }, { confirm: true, ownerId: "peer" }]) assert.equal((await call(deleteAll, body)).status, 400);
  for (const folderIds of [[], ["own", "own"], ["own", "peer-folder"], ["missing"]]) {
    assert.equal((await call(deleteFolders, { confirm: true, folderIds })).status, folderIds.includes("peer-folder") || folderIds.includes("missing") ? 404 : 400);
  }
  assert.equal(writes, 0, "A mixed authorized/unauthorized folder selection deletes nothing");
  signedIn = false;
  assert.equal((await call(deleteAll, { confirm: true })).status, 401);
  signedIn = true;
  viewer = { ...users[1], role: "DELIVERY_STAFF" };
  assert.equal((await call(deleteAll, { confirm: true })).status, 403);
  assert.equal((await call(deleteFolders, { confirm: true, folderIds: ["own"] })).status, 403);
  viewer = users[1];
  failFolderDelete = true;
  const originalLog = console.error; console.error = () => {};
  try { assert.equal((await call(deleteFolders, { confirm: true, folderIds: ["own"] })).status, 500); }
  finally { console.error = originalLog; }
  assert(records.some(record => record.id === "r1"), "Folder failure rolls back deleted records");
  failFolderDelete = false;
  const removed = await call(deleteFolders, { confirm: true, folderIds: ["own", "child"] });
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { deletedRecords: 2, deletedFolders: 2 });
  assert.deepEqual(records.map(record => record.id), ["r3", "legacy"]);
  assert.deepEqual(folders.map(folder => folder.id), ["peer-folder"]);
  const all = await call(deleteAll, { confirm: true });
  assert.deepEqual(await all.json(), { deletedRecords: 1, deletedFolders: 0 });
  assert.deepEqual(records.map(record => record.id), ["r3"], "Peer data survives Delete all");
  viewer = users[0];
  const managerDelete = await call(deleteFolders, { confirm: true, folderIds: ["peer-folder"] });
  assert.equal(managerDelete.status, 200, "Reporting managers can delete subordinate folders");
  assert.equal(records.length, 0);
});
