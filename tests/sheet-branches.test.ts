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
      findFirst: async ({ where }: { where: Record<string, unknown> }) => { const row = find(where); return row ? { ...row } : null; },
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

test("sheet headers map branch and job role; blank Company IDs use name-based matching", () => {
  assert.equal(mapSheetCrmFields({ recordId: "R1", cells: { Name: "ABC", "Company ID": "" }, sourceRemoved: false }, "Textiles").sheetCompanyId, undefined);
  assert.equal(mapSheetCrmFields({ recordId: "R1", cells: { "Company Name": "", Name: "ABC" }, sourceRemoved: false }, "Textiles").name, "ABC");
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
  const moved = await db.sync("R1", { ...person("Priya"), "Company ID": "C002" });
  assert.notEqual(moved.companyId, first.companyId);
  assert.equal(db.tables.company.length, 2);
  assert.equal(db.tables.contact.find(row => row.id === first.contactId)?.phone, "9000000009", "Old CRM contact remains for its existing history");
  assert.equal(db.tables.googleSheetCrmLink.find(row => row.recordId === "R1")?.companyId, moved.companyId);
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

test("changing one shared legacy row to a different Company ID relinks only that row", async () => {
  const db = database();
  const legacy = (name: string) => ({ Name: "ABC Textiles", "Contact Name": name, Phone: "9000000001" });
  await db.sync("R1", legacy("Priya")); await db.sync("R2", legacy("Ramesh"));
  await db.sync("R1", person("Priya"));
  const moved = await db.sync("R2", { ...person("Ramesh"), "Company ID": "C002" });
  assert.equal(db.tables.company.length, 2);
  assert.notEqual(db.tables.googleSheetCrmLink.find(row => row.recordId === "R1")?.companyId, moved.companyId);
  const again = await db.sync("R2", { ...person("Ramesh"), "Company ID": "C002" });
  assert.deepEqual(moved, again);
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


test("existing legacy companies can adopt the same Company ID without blocking sync or moving CRM history", async () => {
  const db = database();
  const one = { Name: "ABC Textiles", "Contact Name": "Priya", Phone: "9000000001", Service: "Old service" };
  const two = { Name: "ABC Salem", "Contact Name": "Ramesh", Phone: "9000000002", Service: "Sheet service" };
  const beforeOne = await db.sync("R1", one);
  const beforeTwo = await db.sync("R2", two);
  assert.notEqual(beforeOne.companyId, beforeTwo.companyId);
  const target = await db.sync("R1", { ...one, "Company ID": "C001" });
  const linked = await db.sync("R2", { ...two, Name: "ABC Textiles", "Company ID": "C001" });
  assert.equal(linked.companyId, target.companyId);
  assert.equal(linked.clientId, target.clientId);
  assert.equal(db.tables.client.find(row => row.id === target.clientId)?.service, "Sheet service", "Unchanged source values apply to the newly selected target");
  assert.equal(db.tables.company.length, 2, "The previous company is retained for history");
  assert.equal(db.tables.contact.find(row => row.id === beforeTwo.contactId)?.companyId, beforeTwo.companyId);
  assert.equal(db.tables.client.find(row => row.id === beforeTwo.clientId)?.companyId, beforeTwo.companyId);
  assert.equal(db.tables.contact.find(row => row.id === linked.contactId)?.name, "Ramesh");
  assert.equal(db.tables.googleSheetCrmLink.find(row => row.recordId === "R2")?.companyId, target.companyId);
  const sizes = [db.tables.company.length, db.tables.contact.length, db.tables.client.length];
  await db.sync("R2", { ...two, Name: "ABC Textiles", "Company ID": "C001" });
  assert.deepEqual([db.tables.company.length, db.tables.contact.length, db.tables.client.length], sizes);
});

test("blank Company ID on an identified row preserves its company while applying sheet edits", async () => {
  const db = database();
  const before = await db.sync("R1", person("Priya"));
  const after = await db.sync("R1", { ...person("Priya"), "Company ID": "", Phone: "9000000009" });
  assert.deepEqual(before, after);
  assert.equal(db.tables.contact.find(row => row.id === before.contactId)?.phone, "9000000009");
});

test("duplicate matching contacts use the earliest exact identity without blocking or overwriting another person", async () => {
  const db = database();
  const first = await db.sync("R1", { Name: "Person A", Phone: "9000000001" });
  const original = db.tables.contact.find(row => row.id === first.contactId)!;
  db.tables.contact.push({ ...original, id: "duplicate-contact", consentStatus: "OPTED_IN" });
  const same = await db.sync("R2", { Name: "Person A", Phone: "9000000001" });
  assert.equal(same.contactId, first.contactId);
  const other = await db.sync("R3", { Name: "Person A", "Contact Name": "Person B", Phone: "9000000001" });
  assert.notEqual(other.contactId, first.contactId);
  assert.equal(db.tables.contact.find(row => row.id === "duplicate-contact")?.consentStatus, "OPTED_IN");
  assert.equal(db.tables.contact.find(row => row.id === first.contactId)?.name, "Person A");
});
