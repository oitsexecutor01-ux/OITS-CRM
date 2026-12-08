import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { POST } from "../src/app/api/data/bulk-import/route";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { BULK_FIELDS, type BulkRow } from "../src/lib/bulk-data-import";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");

test("campaign bulk imports atomically save Data and campaign membership, reuse an own folder, skip duplicates and enforce access", async t => {
  const users = [
    { id: "exec", name: "Executive", role: "SALES_STAFF" as const, orgRole: "EXECUTIVE" as const, reportsToId: "manager", isActive: true },
    { id: "peer", name: "Peer", role: "SALES_STAFF" as const, orgRole: "EXECUTIVE" as const, reportsToId: "manager", isActive: true },
  ];
  let actor = users[0];
  const campaigns = [{ id: "campaign", name: "Doctors campaign", ownerId: "exec" }, { id: "other", name: "Other campaign", ownerId: "exec" }];
  const companies: { id: string; name: string; assignedStaffId: string }[] = [];
  const folders: { id: string; name: string; ownerId: string }[] = [];
  const records: { id: string; companyId: string; folderId: string; ownerId: string }[] = [];
  const members: { campaignId: string; dataRecordId: string }[] = [];
  let failMembership = false;
  const stub = (target: object, key: string, replacement: unknown) => {
    const before = Reflect.get(target, key); Reflect.set(target, key, replacement); t.after(() => Reflect.set(target, key, before));
  };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma.campaign, "findFirst", async ({ where }: { where: { id: string; ownerId?: { in: string[] } } }) => campaigns.find(campaign => campaign.id === where.id && (!where.ownerId || where.ownerId.in.includes(campaign.ownerId))) || null);
  stub(prisma.dataFolder, "findFirst", async ({ where }: { where: { id: string; ownerId: string } }) => folders.find(folder => folder.id === where.id && folder.ownerId === where.ownerId) || null);
  stub(prisma.dataFolder, "upsert", async ({ where, create }: { where: { id: string }; create: typeof folders[number] }) => {
    let folder = folders.find(folder => folder.id === where.id);
    if (!folder) { folder = create; folders.push(folder); }
    return folder;
  });
  stub(prisma.company, "findMany", async () => companies.filter(company => company.assignedStaffId === actor.id));
  stub(prisma.contact, "findMany", async () => []);
  stub(prisma.lead, "findMany", async () => []);
  stub(prisma.dataRecord, "findMany", async ({ where }: { where: { folderId: string; ownerId: { in: string[] }; company: unknown } }) => {
    assert(where.company); return records.filter(record => record.folderId === where.folderId && where.ownerId.in.includes(record.ownerId)).map(record => ({ company: companies.find(company => company.id === record.companyId) }));
  });
  stub(prisma.company, "createMany", async ({ data }: { data: typeof companies }) => { companies.push(...data); return { count: data.length }; });
  stub(prisma.contact, "createMany", async ({ data }: { data: unknown[] }) => ({ count: data.length }));
  stub(prisma.dataRecord, "createMany", async ({ data }: { data: typeof records }) => { records.push(...data); return { count: data.length }; });
  stub(prisma.campaignMember, "createMany", async ({ data }: { data: typeof members }) => {
    if (failMembership) throw new Error("Campaign membership failed");
    assert(data.every(member => records.some(record => record.id === member.dataRecordId)), "Members link exact Data IDs created in this transaction");
    members.push(...data); return { count: data.length };
  });
  stub(prisma.importBatch, "create", async () => ({ id: "batch" }));
  stub(prisma, "$queryRaw", async () => []);
  stub(prisma, "$transaction", async (run: (tx: typeof prisma) => unknown) => {
    const lengths = [companies.length, folders.length, records.length, members.length];
    try { return await run(prisma); } catch (error) {
      [companies, folders, records, members].forEach((rows, index) => rows.splice(lengths[index])); throw error;
    }
  });
  const row = (companyName: string, rowNumber = 1): BulkRow => ({ ...Object.fromEntries(BULK_FIELDS.map(field => [field.key, ""])), rowNumber, companyName, service: "General enquiry" }) as BulkRow;
  async function call(action: "PREVIEW" | "COMMIT", rows: BulkRow[], extra = {}) {
    const token = await signSessionToken({ sub: actor.id, role: actor.role, name: actor.name, email: "test@example.invalid" });
    return workAsyncStorage.run({ route: "/api/data/bulk-import" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } },
      () => POST(new Request("http://localhost/api/data/bulk-import", { method: "POST", body: JSON.stringify({ action, campaignId: "campaign", fileName: "doctors.csv", rows, ...extra }) }))));
  }
  assert.equal((await call("PREVIEW", [row("Doctor A")])).status, 200, "No folder is required for campaign imports");
  assert.equal((await call("COMMIT", [row("Doctor A")], { folderId: "foreign" })).status, 404);
  assert.equal((await call("COMMIT", [row("Doctor A")], { campaignId: "missing" })).status, 404);
  actor = users[1];
  for (const action of ["PREVIEW", "COMMIT"] as const) assert.equal((await call(action, [row("Doctor A")])).status, 404, "Peers cannot import into another account's campaign");
  actor = users[0];
  const imported = await call("COMMIT", [row("Doctor A"), row("Doctor A", 2), { ...row("Invalid", 3), email: "invalid-email" }]);
  assert.equal(imported.status, 201);
  assert.deepEqual((await imported.json()).results.map((row: { outcome: string }) => row.outcome), ["IMPORTED", "SKIPPED", "FAILED"]);
  assert.equal(records.length, 1); assert.equal(members.length, 1); assert.equal(folders.length, 1);
  assert.equal(folders[0].ownerId, actor.id); assert.equal(records[0].folderId, folders[0].id);
  assert.equal(members[0].campaignId, "campaign");
  assert(!members.some(member => member.campaignId === "other"));
  assert.equal((await call("COMMIT", [row("Doctor B")])).status, 201);
  assert.equal(folders.length, 1, "All batches reuse the campaign's import folder");
  assert.equal((await (await call("COMMIT", [row("Doctor A")])).json()).results[0].outcome, "SKIPPED");
  assert.equal(records.length, 2); assert.equal(members.length, 2);
  const reusePreview = await call("PREVIEW", [row("Doctor A")], { reuseExisting: true });
  assert((await reusePreview.json()).rows[0].duplicateReasons.length, "Reuse preview recognizes records already in the campaign folder");
  failMembership = true;
  const before = console.error; console.error = () => {};
  try { assert.equal((await call("COMMIT", [row("Doctor C")])).status, 500); } finally { console.error = before; }
  assert.equal(companies.length, 2); assert.equal(records.length, 2); assert.equal(members.length, 2, "Failed campaign attachment rolls back Data too");
  failMembership = false;
  assert.equal((await call("COMMIT", [row("Doctor C")])).status, 201);
  campaigns.splice(0, 1);
  assert.equal((await call("COMMIT", [row("Doctor D")])).status, 404, "Campaign access is rechecked for each batch");
  assert.equal(records.length, 3); assert.equal(members.length, 3);
});
