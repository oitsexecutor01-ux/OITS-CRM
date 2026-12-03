import assert from "node:assert/strict";
import { test } from "node:test";
import type { Prisma } from "@prisma/client";
import { mapSheetCrmFields, syncSheetCrmRecord } from "../src/lib/google-sheets-crm";
import type { SheetRecord } from "../src/lib/google-sheets-data";

const row = (cells: Record<string, string>): SheetRecord => ({ recordId: "S001", cells, sourceRemoved: false });
const input = { Name: "BVHSS", Phone: "6379987741", Email: "bvhs@example.invalid", City: "Salem", Address: "Maravanery" };

test("sheet fields map organisation and contact details, preserve missing columns, and require a name", () => {
  const data = mapSheetCrmFields(row(input), "School");
  assert.equal(data.name, "BVHSS"); assert.equal(data.contactName, "BVHSS"); assert.equal(data.phone, input.Phone); assert.equal(data.industry, "School");
  assert.equal("service" in data, false); assert.equal("notes" in data, false);
  const mapped = mapSheetCrmFields(row({ "Company Name": "Hospital A", "Contact Person": "Doctor A", "Mobile Number": "00123", "Pin Code": "600001", Service: "Video", Notes: "Keep me" }), "Hospital");
  assert.equal(mapped.contactName, "Doctor A"); assert.equal(mapped.phone, "00123"); assert.equal(mapped.service, "Video"); assert.equal(mapped.postalCode, "600001");
  assert.throws(() => mapSheetCrmFields(row({ Phone: "123" }), "School"), /Name or Company Name/);
});

function fixture(existing = false) {
  let company: Record<string, unknown> | null = existing ? { id: "co", name: "BVHSS", normalizedName: "bvhss", tags: ["Important"], assignedStaffId: "staff", source: "Referral" } : null;
  let contact: Record<string, unknown> | null = existing ? { id: "ct", companyId: "co", name: "Existing contact", phone: input.Phone, consentStatus: "OPTED_OUT" } : null;
  let client: Record<string, unknown> | null = existing ? { id: "cl", companyId: "co", service: "Existing service", primaryContactId: "ct", quotedAmount: "50000", status: "ON_HOLD" } : null;
  const links = new Map<string, Record<string, unknown>>();
  const counts = { company: 0, contact: 0, client: 0 };
  const key = (args: { where: { categoryId_recordId: { categoryId: string; recordId: string } } }) => `${args.where.categoryId_recordId.categoryId}:${args.where.categoryId_recordId.recordId}`;
  const tx = {
    googleSheetCrmLink: {
      findUnique: async (args: Parameters<typeof key>[0]) => links.has(key(args)) ? { ...links.get(key(args)), company: company && { ...company }, contact: contact && { ...contact } } : null,
      upsert: async (args: Parameters<typeof key>[0] & { create: Record<string, unknown>; update: Record<string, unknown> }) => { links.set(key(args), { ...(links.get(key(args)) || args.create), ...args.update }); },
    },
    company: {
      findUnique: async (args: { where: { normalizedName: string } }) => company?.normalizedName === args.where.normalizedName ? { ...company } : null,
      create: async ({ data }: { data: Record<string, unknown> }) => { counts.company++; company = { id: existing ? "private-co" : "co", ...data }; return { ...company }; },
      update: async ({ data }: { data: Record<string, unknown> }) => { Object.assign(company!, data); return { ...company }; },
    },
    contact: {
      findMany: async ({ where }: { where: { companyId: string } }) => contact?.companyId === where.companyId ? [{ ...contact }] : [], count: async () => contact ? 1 : 0,
      create: async ({ data }: { data: Record<string, unknown> }) => { counts.contact++; contact = { id: "ct", ...data }; return { ...contact }; },
      update: async ({ data }: { data: Record<string, unknown> }) => { Object.assign(contact!, data); return { ...contact }; },
    },
    client: {
      findUnique: async ({ where }: { where: { companyId: string } }) => client?.companyId === where.companyId ? { ...client } : null,
      create: async ({ data }: { data: Record<string, unknown> }) => { counts.client++; client = { id: "cl", ...data }; return { ...client }; },
      update: async ({ data }: { data: Record<string, unknown> }) => { Object.assign(client!, data); return { ...client }; },
    },
  };
  return { tx: tx as unknown as Prisma.TransactionClient, counts, links, get company() { return company!; }, get contact() { return contact!; }, get client() { return client!; } };
}

test("repeated sync reuses company/contact/client, updates linked fields and preserves CRM-only edits", async () => {
  const f = fixture();
  const first = await syncSheetCrmRecord(f.tx, "school", row(input), "School");
  assert.deepEqual(first, { companyId: "co", contactId: "ct", clientId: "cl" });
  assert.deepEqual(f.counts, { company: 1, contact: 1, client: 1 });
  assert.equal(f.company.city, "Salem"); assert.equal(f.company.address, "Maravanery"); assert.equal(f.contact.email, input.Email); assert.equal(f.client.primaryContactId, "ct");
  f.company.city = "CRM city"; f.client.service = "CRM service";
  await syncSheetCrmRecord(f.tx, "school", row(input), "School");
  assert.deepEqual(f.counts, { company: 1, contact: 1, client: 1 }); assert.equal(f.company.city, "CRM city"); assert.equal(f.client.service, "CRM service");
  await syncSheetCrmRecord(f.tx, "school", row({ ...input, Name: "BVHSS renamed", City: "Chennai", Phone: "12345", Email: "", Service: "Video" }), "Education");
  assert.equal(f.company.name, "BVHSS renamed"); assert.equal(f.company.city, "Chennai"); assert.equal(f.company.industry, "Education"); assert.equal(f.contact.phone, "12345"); assert.equal(f.contact.email, null); assert.equal(f.client.service, "Video");
  assert.deepEqual(f.counts, { company: 1, contact: 1, client: 1 });
});

test("existing CRM company/contact/client are linked without resetting owner, consent, deal fields or client status", async () => {
  const f = fixture(true);
  await syncSheetCrmRecord(f.tx, "school", row(input), "School");
  assert.deepEqual(f.counts, { company: 0, contact: 0, client: 0 });
  assert.equal(f.company.assignedStaffId, "staff"); assert.equal(f.company.source, "Referral"); assert((f.company.tags as string[]).includes("Important"));
  assert.equal(f.contact.consentStatus, "OPTED_OUT"); assert.equal(f.client.quotedAmount, "50000"); assert.equal(f.client.status, "ON_HOLD"); assert.equal(f.client.service, "Existing service");
  // Same ID in another tab is a separate source mapping, reusing the existing CRM identity.
  await syncSheetCrmRecord(f.tx, "other", row(input), "Other");
  assert.equal(f.links.size, 2); assert.deepEqual(f.counts, { company: 0, contact: 0, client: 0 });
});


test("a private sheet creates scoped CRM records instead of reusing a same-name company from the shared CRM", async () => {
  const f = fixture(true);
  const result = await syncSheetCrmRecord(f.tx, "private", row(input), "School", "member-b");
  assert.equal(result.companyId, "private-co");
  assert.equal(f.company.normalizedName, "sheet:member-b:bvhss");
  assert.equal(f.company.sheetOwnerId, "member-b");
  assert.equal(f.company.assignedStaffId, "member-b");
  assert.equal(f.contact.companyId, result.companyId);
  assert.equal(f.client.companyId, result.companyId);
  await syncSheetCrmRecord(f.tx, "private", row(input), "School", "member-b");
  assert.deepEqual(f.counts, { company: 1, contact: 1, client: 1 });
});
