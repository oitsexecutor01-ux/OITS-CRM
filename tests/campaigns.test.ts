import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { campaignSchema, campaignMembersSchema } from "../src/lib/campaigns";
import { dataRecordsCsv, type ExportDataRow } from "../src/lib/data-export";
import { campaignModel } from "../src/lib/campaign-access";
import { POST as addMembers } from "../src/app/api/campaigns/[id]/members/route";
import { GET as list, POST as create } from "../src/app/api/campaigns/route";
import { GET as detail, PATCH as edit, DELETE as remove } from "../src/app/api/campaigns/[id]/route";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import type { OrgNode } from "../src/lib/organization";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
const input = { name: "Doctors outreach", date: "2026-12-10", channel: "PHONE", recordIds: ["d1", "d2"] };

test("campaign validation allows empty campaigns and rejects invalid dates, duplicate audiences and ownership injection", () => {
  assert(campaignSchema.safeParse(input).success);
  assert(campaignSchema.safeParse({ ...input, recordIds: [] }).success);
  assert(campaignSchema.safeParse({ name: input.name, date: input.date, channel: input.channel }).success);
  assert.equal(campaignMembersSchema.safeParse({ recordIds: [] }).success, false);
  for (const patch of [{ date: "2026-02-30" }, { date: "invalid" }, { recordIds: ["d1", "d1"] }, { ownerId: "peer" }, { channel: "SMS" }, { name: " " }]) {
    assert.equal(campaignSchema.safeParse({ ...input, ...patch }).success, false);
  }
  assert.throws(() => campaignModel({} as Parameters<typeof campaignModel>[0]), /restart/);
});

test("filtered CSV contains exactly supplied records, all contacts and safely escaped Unicode values", () => {
  const selected: ExportDataRow[] = [{ id: "d1", createdAt: "2026-12-05", company: { name: 'சிவன், "Clinic"', industry: "Doctor", city: "Salem" }, owner: { name: "Executive" }, payload: {
    service: "=HYPERLINK(test)", contacts: [{ name: "Doctor One", phone: "+919876543210" }, { name: "Doctor Two", email: "two@example.com" }],
  } }];
  const csv = dataRecordsCsv(selected);
  assert(csv.startsWith("\uFEFF"));
  assert(csv.includes('சிவன், ""Clinic""'));
  assert(csv.includes("Doctor One\nDoctor Two"));
  assert(csv.includes("'=HYPERLINK(test)"));
  assert(csv.includes("'+919876543210"));
  assert(!csv.includes("unselected"));
  assert.equal(dataRecordsCsv([]).split("\r\n").length, 1, "Empty exports contain only headings");
});

test("campaigns save exactly selected IDs and enforce reporting access on create, list and direct detail", async t => {
  const users: OrgNode[] = [
    { id: "exec", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "manager", role: "SALES_MANAGER", orgRole: "MANAGER", isActive: true },
    { id: "peer", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "junior", role: "SALES_STAFF", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "exec", isActive: true },
    { id: "founder", role: "FOUNDER_ADMIN", orgRole: "FOUNDER", isActive: true },
  ];
  let viewer = users[0], signedIn = true;
  type Row = { id: string; ownerId: string; company: { name: string } };
  const rows: Row[] = [{ id: "d1", ownerId: "exec", company: { name: "Doctor One" } }, { id: "d2", ownerId: "exec", company: { name: "Doctor Two" } }, { id: "hidden", ownerId: "peer", company: { name: "Peer Doctor" } }];
  type Saved = { id: string; ownerId: string; name: string };
  let saved: Saved[] = [];
  let members: { campaignId: string; dataRecordId: string }[] = [];
  let writes = 0;
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => Reflect.set(target, key, original));
  };
  type Scope = { in: string[] } | undefined;
  const visible = (id: string, scope: Scope) => !scope || scope.in.includes(id);
  stub(prisma.user, "findUnique", async () => viewer);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma, "$transaction", async (run: (db: typeof prisma) => Promise<unknown>) => {
    const beforeCampaigns = [...saved], beforeMembers = [...members];
    try { return await run(prisma); } catch (error) { saved = beforeCampaigns; members = beforeMembers; throw error; }
  });
  stub(prisma, "$queryRaw", async () => []);
  stub(prisma.dataRecord, "count", async ({ where }: { where: { id: { in: string[] }; ownerId: Scope; company: unknown } }) => {
    assert(where.company, "Audience validation applies company read scope");
    return rows.filter(row => where.id.in.includes(row.id) && visible(row.ownerId, where.ownerId)).length;
  });
  stub(prisma.campaign, "create", async ({ data }: { data: Saved }) => { writes++; const row = { ...data, id: `c${saved.length + 1}` }; saved.push(row); return row; });
  stub(prisma.campaignMember, "createMany", async ({ data, skipDuplicates }: { data: typeof members; skipDuplicates?: boolean }) => { const additions = skipDuplicates ? data.filter(row => !members.some(member => member.campaignId === row.campaignId && member.dataRecordId === row.dataRecordId)) : data; members.push(...additions); return { count: additions.length }; });
  stub(prisma.campaign, "findMany", async ({ where, include }: { where: { ownerId: Scope }; include: unknown }) => {
    assert(JSON.stringify(include).includes("dataRecord"), "Campaign counts are limited to accessible members");
    return saved.filter(row => visible(row.ownerId, where.ownerId));
  });
  stub(prisma.campaign, "findFirst", async ({ where }: { where: { id: string; ownerId: Scope } }) => saved.find(row => row.id === where.id && visible(row.ownerId, where.ownerId)) || null);
  stub(prisma.campaign, "update", async ({ where, data }: { where: { id: string; ownerId: Scope }; data: Partial<Saved> }) => {
    const index = saved.findIndex(row => row.id === where.id && visible(row.ownerId, where.ownerId));
    if (index < 0) throw new Prisma.PrismaClientKnownRequestError("Campaign unavailable", { code: "P2025", clientVersion: "6.19.3" });
    saved[index] = { ...saved[index], ...data }; return saved[index];
  });
  stub(prisma.campaign, "deleteMany", async ({ where }: { where: { id: string; ownerId: Scope } }) => {
    const removed = saved.filter(row => row.id === where.id && visible(row.ownerId, where.ownerId));
    saved = saved.filter(row => !removed.includes(row));
    members = members.filter(member => !removed.some(row => row.id === member.campaignId));
    return { count: removed.length };
  });
  stub(prisma.dataRecord, "findMany", async ({ where }: { where: { campaigns: { some: { campaignId: string } }; ownerId: Scope; company: unknown } }) => {
    assert(where.company);
    return rows.filter(row => visible(row.ownerId, where.ownerId) && members.some(member => member.campaignId === where.campaigns.some.campaignId && member.dataRecordId === row.id));
  });
  async function call(handler: () => Promise<Response>) {
    const token = await signSessionToken({ sub: viewer.id, role: viewer.role, name: "Test", email: "test@example.invalid" });
    return workAsyncStorage.run({ route: "/api/campaigns" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => signedIn && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, handler));
  }
  const post = (body: unknown) => call(() => create(new Request("http://localhost/api/campaigns", { method: "POST", body: JSON.stringify(body) })));
  assert.equal((await post({ ...input, recordIds: ["d1", "hidden"] })).status, 409);
  assert.equal((await post({ ...input, recordIds: ["removed"] })).status, 409);
  assert.equal(writes, 0, "Inaccessible/missing selections cannot partially create campaigns");
  const empty = await post({ ...input, recordIds: [] });
  assert.equal(empty.status, 201, "Campaigns can be created before choosing Data");
  assert.equal((await empty.json()).recordCount, 0);
  assert.equal(members.length, 0);
  saved = [];
  const response = await post(input);
  assert.equal(response.status, 201);
  assert.equal((await response.json()).recordCount, 2);
  assert.equal(saved[0].ownerId, "exec");
  assert.deepEqual(members.map(member => member.dataRecordId), ["d1", "d2"]);
  rows.push({ id: "later", ownerId: "exec", company: { name: "Doctor added later" } });
  const getDetail = () => call(() => detail(new Request("http://localhost/api/campaigns/c1"), { params: Promise.resolve({ id: "c1" }) }));
  for (const account of users) {
    viewer = account;
    const canRead = ["exec", "manager", "founder"].includes(viewer.id);
    assert.equal((await (await call(list)).json()).campaigns.length, canRead ? 1 : 0, `${viewer.id}: campaign listing`);
    const result = await getDetail();
    assert.equal(result.status, canRead ? 200 : 404, `${viewer.id}: direct campaign URL`);
    if (canRead) assert.deepEqual((await result.json()).records.map((row: Row) => row.id), ["d1", "d2"], "New matches do not change the saved audience");
  }
  const updateBody = { name: "Updated Doctors", date: "2026-12-11", channel: "EMAIL", status: "IN_PROGRESS", notes: "New goal" };
  const mutate = (handler: typeof edit | typeof remove, method: string, body: unknown) => call(() => handler(new Request("http://localhost/api/campaigns/c1", { method, body: JSON.stringify(body) }), { params: Promise.resolve({ id: "c1" }) }));
  viewer = users[0];
  assert.equal((await mutate(edit, "PATCH", { ...updateBody, recordIds: ["hidden"] })).status, 400, "Editing cannot replace the audience");
  assert.equal((await mutate(edit, "PATCH", { ...updateBody, ownerId: "peer" })).status, 400, "Editing cannot change campaign ownership");
  assert.equal((await mutate(edit, "PATCH", { ...updateBody, date: "2026-02-30" })).status, 400);
  assert.equal((await mutate(remove, "DELETE", { confirm: false })).status, 400);
  const originalLog = console.error; console.error = () => {};
  try {
    for (const account of [users[2], users[3]]) {
      viewer = account;
      assert.equal((await mutate(edit, "PATCH", updateBody)).status, 404, "Peers and subordinates cannot edit campaigns");
      assert.equal((await mutate(remove, "DELETE", { confirm: true })).status, 404, "Peers and subordinates cannot delete campaigns");
    }
  } finally { console.error = originalLog; }
  for (const account of [users[0], users[1]]) {
    viewer = account;
    const edited = await mutate(edit, "PATCH", updateBody);
    assert.equal(edited.status, 200, "Owners and reporting superiors may edit");
    assert.equal((await edited.json()).campaign.name, updateBody.name);
    assert.deepEqual(members.map(member => member.dataRecordId), ["d1", "d2"], "Editing metadata preserves the saved audience");
  }
  const add = (recordIds: string[], id = "c1") => call(() => addMembers(new Request(`http://localhost/api/campaigns/${id}/members`, { method: "POST", body: JSON.stringify({ recordIds }) }), { params: Promise.resolve({ id }) }));
  viewer = users[0];
  assert.equal((await add([])).status, 400);
  assert.equal((await add(["later", "hidden"])).status, 409, "A mixed inaccessible selection must not partially add records");
  assert.equal(members.length, 2);
  assert.equal((await add(["removed"])).status, 409);
  assert.equal((await add(["d1"], "missing")).status, 404);
  viewer = users[2];
  assert.equal((await add(["hidden"])).status, 404, "Peers cannot add records to this campaign");
  viewer = users[3];
  assert.equal((await add(["d1"])).status, 404, "Subordinates cannot add records to a superior's campaign");
  viewer = users[1];
  const addition = await add(["d1", "later"]);
  assert.equal(addition.status, 200, "A reporting superior can add matching records");
  assert.equal((await addition.json()).addedRecords, 1);
  assert.equal((await (await add(["d1", "later"])).json()).addedRecords, 0, "Repeated moves skip duplicates");
  assert.deepEqual(members.map(member => member.dataRecordId), ["d1", "d2", "later"]);
  const rowCount = rows.length;
  assert.equal((await mutate(remove, "DELETE", { confirm: true })).status, 200);
  assert.equal(saved.length, 0); assert.equal(members.length, 0);
  assert.equal(rows.length, rowCount, "Deleting campaigns preserves original Data records");
  assert.equal((await mutate(remove, "DELETE", { confirm: true })).status, 404);
  viewer = { ...users[0], role: "DELIVERY_STAFF" };
  assert.equal((await mutate(edit, "PATCH", updateBody)).status, 403);
  assert.equal((await mutate(remove, "DELETE", { confirm: true })).status, 403);
  assert.equal((await post(input)).status, 403);
  signedIn = false;
  assert.equal((await call(list)).status, 401);
  assert.equal((await getDetail()).status, 401);
  assert.equal((await post(input)).status, 401);
});
