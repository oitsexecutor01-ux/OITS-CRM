import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { recordDataStatuses } from "../src/lib/record-data-status-server";
import { readDataTemperature, type DataTemperature, type StatusReference } from "../src/lib/record-data-status";
import type { OrgNode } from "../src/lib/organization";

test("record statuses always read original Data across promotion/repeat, without company-wide or stale profile fallback", async t => {
  const users: OrgNode[] = [
    { id: "exec", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
    { id: "manager", role: "SALES_MANAGER", orgRole: "MANAGER", isActive: true },
    { id: "peer", role: "SALES_STAFF", orgRole: "EXECUTIVE", reportsToId: "manager", isActive: true },
  ];
  let status: DataTemperature = "HOT";
  const original = () => ({ id: "data", payload: { status } });
  const stub = (target: object, key: string, replacement: unknown) => {
    const before = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => Reflect.set(target, key, before));
  };
  type Where = { id: { in: string[] }; ownerId?: { in: string[] }; AND?: { assignedStaffId?: { in: string[] }; ownerId?: { in: string[] }; convertedById?: { in: string[] } }[] };
  const allowed = (where: Where) => {
    const scope = where.AND?.[0];
    const ids = where.ownerId?.in || scope?.assignedStaffId?.in || scope?.ownerId?.in;
    return !ids || ids.includes("exec");
  };
  stub(prisma.user, "findMany", async () => users);
  stub(prisma.dataRecord, "findMany", async ({ where }: { where: Where & { company: unknown } }) => {
    assert(where.company, "Data visibility must be applied");
    return allowed(where) && where.id.in.includes("data") ? [original()] : [];
  });
  stub(prisma.lead, "findMany", async ({ where, select }: { where: Where; select: { sourceData: { where: { company: unknown; ownerId?: unknown } } } }) => {
    assert(select.sourceData.where.company, "Nested Data must have company/reporting visibility");
    if (!allowed(where)) return [];
    return where.id.in.flatMap<{ id: string; sourceData: ReturnType<typeof original> | null; repeatFromId: string | null }>(id => id === "lead" ? [{ id, sourceData: original(), repeatFromId: null }]
      : id === "repeat" ? [{ id, sourceData: null, repeatFromId: "enquiry" }]
      : id === "cycle" ? [{ id, sourceData: null, repeatFromId: "cycle-enquiry" }]
      : id === "standalone" ? [{ id, sourceData: null, repeatFromId: null }] : []);
  });
  stub(prisma.enquiry, "findMany", async ({ where }: { where: Where }) => allowed(where) ? where.id.in.flatMap(id =>
    id === "enquiry" ? [{ id, sourceLead: { id: "lead" } }] : id === "cycle-enquiry" ? [{ id, sourceLead: { id: "cycle" } }] : []) : []);
  stub(prisma.client, "findMany", async ({ where }: { where: Where }) => where.id.in.includes("client") ? [{ id: "client", sourceEnquiryId: "enquiry" }] : []);
  const refs: StatusReference[] = [
    { step: "DATA", id: "data" }, { step: "LEADS", id: "lead" }, { step: "LEADS", id: "repeat" },
    { step: "ENQUIRY", id: "enquiry" }, { step: "CLIENTS", id: "client" },
    { step: "LEADS", id: "standalone" }, { step: "LEADS", id: "cycle" }, { step: "DATA", id: "missing" },
  ];
  for (const next of ["HOT", "WARM", "COLD", null] as const) {
    status = next;
    const result = await recordDataStatuses(users[0], refs);
    for (const key of ["DATA:data", "LEADS:lead", "LEADS:repeat", "ENQUIRY:enquiry", "CLIENTS:client"]) {
      assert.deepEqual(result[key], { dataRecordId: "data", status: next }, `${key}: status updates and clears everywhere`);
    }
    for (const key of ["LEADS:standalone", "LEADS:cycle", "DATA:missing"]) assert.equal(result[key], null);
  }
  const manager = await recordDataStatuses(users[1], refs);
  assert.equal(manager["LEADS:lead"]?.dataRecordId, "data");
  const peer = await recordDataStatuses(users[2], refs);
  assert(Object.values(peer).every(value => value === null), "Peers cannot read status through any linked record");
  assert.equal(readDataTemperature({ status: "NEW" }), null, "Pipeline stages are separate from Hot/Warm/Cold");
});
