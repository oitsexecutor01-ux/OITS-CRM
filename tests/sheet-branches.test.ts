import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { syncSheetCrmRecord, mapSheetCrmFields } from "../src/lib/google-sheets-crm";
import { resolveContactBranch } from "../src/lib/company-branches";

type Row = Record<string, unknown> & { id: string };
function matches(row: Row, where: Record<string, unknown>): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === "OR") return (value as Record<string, unknown>[]).some(filter => matches(row, filter));
    if (["categoryId_recordId", "companyId_normalizedName"].includes(key)) return matches(row, value as Record<string, unknown>);
    if (value && typeof value === "object") {
      const filter = value as { equals: string; mode?: string };
      return filter.mode === "insensitive" ? String(row[key]).toLowerCase() === filter.equals.toLowerCase() : row[key] === filter.equals;
    }
    return (row[key] ?? null) === value;
  });
}
function database() {
  const tables = { company: [] as Row[], contact: [] as Row[], client: [] as Row[], companyBranch: [] as Row[], googleSheetCrmLink: [] as Row[] };
  const delegates = Object.fromEntries(Object.entries(tables).map(([model, rows]) => {
    const find = (where: Record<string, unknown>) => rows.find(row => matches(row, where));
    const create = ({ data }: { data: Record<string, unknown> }) => {
      const row: Row = { id: `${model}-${rows.length}`, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) };
      rows.push(row); return { ...row };
    };
    const update = ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      const row = find(where); assert(row);
      const { branch, ...rest } = data;
      Object.assign(row, Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)));
      if (branch) row.branchId = (branch as { connect?: { id: string } }).connect?.id ?? null;
      return { ...row };
    };
    return [model, {
      findUnique: async ({ where, include }: { where: Record<string, unknown>; include?: object }) => {
        const row = find(where); if (!row) return null;
        return include && model === "googleSheetCrmLink" ? { ...row, company: tables.company.find(item => item.id === row.companyId), contact: tables.contact.find(item => item.id === row.contactId) } : { ...row };
      },
      findMany: async ({ where }: { where: Record<string, unknown> }) => rows.filter(row => matches(row, where)).map(row => ({ ...row })),
      count: async ({ where }: { where: Record<string, unknown> }) => rows.filter(row => matches(row, where)).length,
      create: async (args: Parameters<typeof create>[0]) => create(args),
      update: async (args: Parameters<typeof update>[0]) => update(args),
      upsert: async ({ where, create: data, update: patch }: { where: Record<string, unknown>; create: Record<string, unknown>; update: Record<string, unknown> }) => find(where) ? update({ where, data: patch }) : create({ data }),
    }];
  }));
  const tx = delegates as unknown as Prisma.TransactionClient;
  const sync = (recordId: string, cells: Record<string, string>, owner = "staff-a", category = "tab") => syncSheetCrmRecord(tx, category, { recordId, cells, sourceRemoved: false }, "Textiles", owner);
  return { tables, tx, sync };
}
const person = (name: string, branch = "Chennai", phone = "9000000001") => ({ "Company ID": "C001", Name: "ABC Textiles", Branch: branch, "Contact Name": name, Designation: "HR", Phone: phone, City: branch, Address: `${branch} Road` });

test("sheet headers map branch and job role; blank Company IDs are rejected before sync", () => {
  assert.throws(() => mapSheetCrmFields({ recordId: "R1", cells: { Name: "ABC", "Company ID": "" }, sourceRemoved: false }, "Textiles"), /Company ID is required/);
  const fields = mapSheetCrmFields({ recordId: "R1", cells: { ...person("Priya"), Designation: "GM", "Branch City": "Chennai City" }, sourceRemoved: false }, "Textiles");
  assert.equal(fields.sheetCompanyId, "C001"); assert.equal(fields.jobTitle, "GM"); assert.equal(fields.branchCity, "Chennai City");
});

test("one company/client contains two branches and three distinct people, including shared phone numbers; reordered sync is idempotent", async () => {
  const db = database();
  const records = [person("Priya"), person("Ramesh"), person("Kumar", "Coimbatore", "9000000002")];
  for (const [index, cells] of records.entries()) await db.sync(`R${index}`, cells);
  for (const index of [2, 0, 1]) await db.sync(`R${index}`, records[index]);
  assert.equal(db.tables.company.length, 1); assert.equal(db.tables.client.length, 1);
  assert.equal(db.tables.companyBranch.length, 2); assert.equal(db.tables.contact.length, 3);
  assert.equal(db.tables.contact.filter(row => row.isPrimary).length, 1);
  assert.equal(db.tables.company[0].city, undefined);
  assert.deepEqual(db.tables.companyBranch.map(row => row.city).sort(), ["Chennai", "Coimbatore"]);
  assert.deepEqual(db.tables.contact.map(row => row.name), ["Priya", "Ramesh", "Kumar"]);
});

test("permanent row IDs update only the linked person; company ID survives company rename and new contacts", async () => {
  const db = database();
  const first = await db.sync("R1", person("Priya"));
  await db.sync("R2", person("Ramesh"));
  await db.sync("R1", { ...person("Priya"), Name: "ABC Renamed", Phone: "9000000009", Designation: "GM" });
  await db.sync("R3", { ...person("Kumar"), Name: "ABC Renamed" });
  assert.equal(db.tables.company.length, 1);
  assert.equal(db.tables.contact.find(row => row.id === first.contactId)?.phone, "9000000009");
  assert.equal(db.tables.contact.find(row => row.name === "Ramesh")?.phone, "9000000001");
  assert.equal(db.tables.contact.find(row => row.id === first.contactId)?.jobTitle, "GM");
  await assert.rejects(db.sync("R1", { ...person("Priya"), "Company ID": "C002" }), /keep Company ID unchanged/);
});

test("adding Company ID to existing legacy rows reuses their company/contact/client", async () => {
  const db = database();
  const { "Company ID": ignored, Branch: omitted, ...legacy } = person("Priya"); void ignored; void omitted;
  const before = await db.sync("R1", legacy);
  const after = await db.sync("R1", person("Priya"));
  assert.deepEqual(before, after);
  await db.sync("R2", person("Ramesh", "Coimbatore"));
  assert.equal(db.tables.company.length, 1); assert.equal(db.tables.client.length, 1); assert.equal(db.tables.contact.length, 2);
});

test("company IDs are isolated by staff owner and distinguish same-named companies", async () => {
  const db = database();
  const a = await db.sync("R1", person("Priya"));
  const b = await db.sync("R1", person("Priya"), "staff-b", "other-tab");
  const c = await db.sync("R2", { ...person("Priya"), "Company ID": "C002" });
  assert.notEqual(a.companyId, b.companyId); assert.notEqual(a.companyId, c.companyId);
  assert.equal(db.tables.company.length, 3); assert.equal(db.tables.companyBranch.length, 3);
});

test("missing Branch column preserves CRM branch edits, explicit blank removes association, branch edits do not move other contacts", async () => {
  const db = database();
  const first = await db.sync("R1", person("Priya")); await db.sync("R2", person("Ramesh"));
  const oldBranch = db.tables.contact.find(row => row.id === first.contactId)!.branchId;
  await db.sync("R1", person("Priya", "Salem"));
  assert.equal(db.tables.contact.find(row => row.name === "Ramesh")?.branchId, oldBranch);
  const { Branch: ignored, ...withoutBranch } = person("Priya"); void ignored;
  await db.sync("R1", withoutBranch);
  assert.notEqual(db.tables.contact.find(row => row.id === first.contactId)?.branchId, oldBranch);
  await db.sync("R1", { ...person("Priya"), Branch: "" });
  assert.equal(db.tables.contact.find(row => row.id === first.contactId)?.branchId, null);
});

test("unchanged sheet branch fields preserve CRM location edits; manual branch input reuses company-local branches", async () => {
  const db = database(); await db.sync("R1", person("Priya"));
  db.tables.companyBranch[0].city = "CRM city";
  await db.sync("R1", person("Priya")); assert.equal(db.tables.companyBranch[0].city, "CRM city");
  const id = await resolveContactBranch(db.tx, db.tables.company[0].id, { branchName: " CHENNAI ", branchAddress: "Updated Road" });
  assert.equal(id, db.tables.companyBranch[0].id); assert.equal(db.tables.companyBranch.length, 1);
  assert.equal(await resolveContactBranch(db.tx, "other", {}), undefined);
  assert.equal(await resolveContactBranch(db.tx, "other", { branchName: "" }), null);
});

test("different Company IDs cannot split previously shared legacy company links", async () => {
  const db = database();
  const legacy = (name: string) => ({ Name: "ABC Textiles", "Contact Name": name, Phone: "9000000001" });
  await db.sync("R1", legacy("Priya")); await db.sync("R2", legacy("Ramesh"));
  await db.sync("R1", person("Priya"));
  await assert.rejects(db.sync("R2", { ...person("Ramesh"), "Company ID": "C002" }), /same Company ID/);
  assert.equal(db.tables.company.length, 1);
});

test("legacy links in another tab cannot replace a Company ID identity when renaming", async () => {
  const db = database();
  const legacy = { Name: "ABC Textiles", Phone: "9000000001" };
  await db.sync("R1", legacy); await db.sync("R2", legacy, "staff-a", "legacy-tab");
  await db.sync("R1", { ...legacy, "Company ID": "C001" });
  const identity = db.tables.company[0].normalizedName;
  await db.sync("R2", { ...legacy, Name: "ABC Renamed" }, "staff-a", "legacy-tab");
  assert.equal(db.tables.company[0].normalizedName, identity);
  await db.sync("R3", { ...person("Kumar"), Name: "ABC Renamed" });
  assert.equal(db.tables.company.length, 1);
});
