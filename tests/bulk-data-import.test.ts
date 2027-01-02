import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { POST as parseFile } from "../src/app/api/data/bulk-import/parse/route";
import { GET as listFolders, POST as createFolder } from "../src/app/api/data/folders/route";
import { GET as listData } from "../src/app/api/data/route";
import { POST as uploadData } from "../src/app/api/data/bulk-import/route";
import { analyzeBulkRows, bulkPhoneColumns, bulkProfile, bulkResultsCsv, bulkRowSchema, readBulkTable, suggestBulkMapping, validateBulkRow, type BulkRow } from "../src/lib/bulk-data-import";
import { savedSalesProfile } from "../src/lib/sales-flow-client";
import { normalizePhone } from "../src/lib/validators";
import { savedExtraPhones } from "../src/lib/profile-contact";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
const row = (value: Partial<BulkRow> = {}) => bulkRowSchema.parse({ rowNumber: 2, companyName: "Sivan Films", ...value });
const emptyIndex = () => ({ companies: new Set<string>(), phones: new Set<string>(), emails: new Set<string>() });

test("landline formats validate, preserve their source values and deduplicate with country codes", () => {
  for (const phone of ["0422-4355666", "0422 4372244", "(044) 2345 6789", "09876543210", "+91 422 4355666"]) {
    const value = row({ phone, whatsappNumber: phone });
    assert.deepEqual(validateBulkRow(value), [], phone);
    assert.equal(bulkProfile(value).contact?.phone, phone);
  }
  assert.equal(normalizePhone("0422-4355666"), "914224355666");
  assert.equal(normalizePhone("0422-4355666"), normalizePhone("+91 422 4355666"));
  assert.equal(normalizePhone("0044 7911 123456"), "447911123456");
  assert.equal(normalizePhone("+1 202 555 0123"), "12025550123");
  const existing = emptyIndex(); existing.phones.add(normalizePhone("0422-4355666"));
  assert(analyzeBulkRows([row({ phone: "+91 4224355666" })], existing)[0].duplicateReasons.length > 0);
  assert(validateBulkRow(row({ phone: "COIMBATORE" })).some(error => error.includes("column mapping")));
  assert(validateBulkRow(row({ phone: "123" })).length > 0);
  assert.equal(suggestBulkMapping(["Company Name", "Landline Number"]).phone, "Landline Number");
});

test("bulk aliases handle arbitrary column order and leave ambiguous columns unmapped", () => {
  assert.deepEqual(suggestBulkMapping(["Mail ID", "Business_Name", "Contact Person", "Contact Number", "Web", "Location"]), {
    companyName: "Business_Name", contactName: "Contact Person", phone: "Contact Number", email: "Mail ID", website: "Web", address: "Location",
  });
  const ambiguous = suggestBulkMapping(["Mobile", "Phone", "Company", "Business Name", "Mystery Value"]);
  assert.equal(ambiguous.phone, undefined);
  assert.equal(ambiguous.companyName, undefined);
  assert.deepEqual(ambiguous, {});
});

test("bulk table parsing keeps source row numbers and requires unique headers", () => {
  const table = readBulkTable([[], ["Company", "Mobile"], [], ["A Works", "09876543210"]]);
  assert.equal(table.rows[0].rowNumber, 4);
  assert.equal(table.rows[0].cells.Mobile, "09876543210");
  assert.throws(() => readBulkTable([["Company", "company"], ["A", "B"]]), /unique/);
  const unnamed = readBulkTable([["Company", "", "", "Email", ""], ["A", "9876543210", "", "a@example.com", ""]]);
  assert.deepEqual(unnamed.headers, ["Company", "Column B (no heading)", "Email"]);
  assert.equal(unnamed.rows[0].cells["Column B (no heading)"], "9876543210");
  assert.equal(unnamed.rows[0].cells.Email, "a@example.com");
  assert.equal(unnamed.suggestedMapping.phone, undefined);
  assert.equal(unnamed.warnings.length, 1);
  assert.throws(() => readBulkTable([["Company"]]), /at least one/);
});

test("bulk imports allow title rows and oversized headings without guessing field mappings", () => {
  const values = [["Business Directory"], [], ["Company", "Mobile"], ["A Works", "9876543210"]];
  const table = readBulkTable(values, 3);
  assert.equal(table.headerRow, 3);
  assert.equal(table.rows[0].rowNumber, 4);
  assert.equal(table.suggestedMapping.companyName, "Company");
  assert.equal(table.rows[0].cells.Mobile, "9876543210");
  assert.throws(() => readBulkTable(values, 2), /header row is empty/);
  const long = readBulkTable([["x".repeat(201), "Company"], ["keep this", "A Works"]]);
  assert.equal(long.rows[0].cells["Column A (long heading)"], "keep this");
  assert.equal(long.warnings.length, 1);
  const conflict = readBulkTable([["Column B (no heading)", ""], ["first", "second"]]);
  assert.deepEqual(conflict.headers, ["Column B (no heading)", "Column B (no heading) 2"]);
});

test("BNI directory title and notes are excluded; row seven and Member Name are detected", () => {
  const headers = ["Region Name", "Chapter Name", "Member Name", "Company Name", "Business Category", "Business Location", "Contact Number", "Email ID", "Website", "Chapter Meeting Day & Time", "Source URL", "BNI Member Profile"];
  const values = [[], ["", "BNI Member Directory"], ["", "All Members"], [], ["", "Public records checked"], ["", "Blank fields were not verified"],
    ["", ...headers], ["", "Chennai", "Chapter One", "Test Person", "Test Company", "Production", "Chennai", "9876543210", "test@example.com", "example.com", "Tuesday", "", ""]];
  const table = readBulkTable(values);
  assert.equal(table.headerRow, 7);
  assert.equal(table.rows.length, 1);
  assert.equal(table.rows[0].rowNumber, 8);
  assert.equal(table.suggestedMapping.companyName, "Company Name");
  assert.equal(table.suggestedMapping.contactName, "Member Name");
  assert.equal(table.suggestedMapping.phone, "Contact Number");
  assert.equal(table.rows[0].cells["Company Name"], "Test Company");
  assert.equal(table.warnings.length, 1);
  // Manual selection always takes priority, including a header with unfamiliar names.
  assert.equal(readBulkTable(values, 2).headerRow, 2);
  const ambiguous = [["Company", "Email", "Phone"], ["Company Name", "Mobile", "Contact Name"], ["A Works", "9876543210", "Test Person"]];
  assert.equal(readBulkTable(ambiguous).headerRow, 1, "Distinct equally strong header candidates do not cause an automatic jump");
});

test("server row validation rejects bad email/mobile and preserves valid Data promotion profiles", () => {
  const valid = row({ contactName: "Kumar", email: "kumar@example.com", phone: "+91 98765 43210", address: "12 Main Road", website: "sivanfilms.com" });
  assert.deepEqual(validateBulkRow(valid), []);
  assert.equal(bulkProfile(valid).contact?.whatsappNumber, valid.phone, "Missing WhatsApp falls back to mobile in saved profiles");
  assert.equal(bulkProfile(row({ phone: "9876543210", whatsappNumber: "9123456789" })).contact?.whatsappNumber, "9123456789", "Explicit WhatsApp is preserved");
  assert.equal(bulkProfile(row()).contact, null, "No numbers are invented when mobile is absent");
  assert.equal(analyzeBulkRows([valid], emptyIndex())[0].whatsappNumber, valid.phone, "Preview and report show the mobile fallback");
  assert(savedSalesProfile(bulkProfile(valid)), "Imported profile can use the existing Data → Leads promotion");
  assert(validateBulkRow(row({ phone: "123", email: "bad-email" })).some(error => error.includes("Mobile")));
  assert(validateBulkRow(row({ phone: "9999999999abc" })).some(error => error.includes("Mobile")));
  const missingCompany = row({ companyName: "", contactName: "Kumar", phone: "9876543210" });
  assert.deepEqual(validateBulkRow(missingCompany), []);
  assert.equal(bulkProfile(missingCompany).companyName, "Company not provided");
  assert.equal(bulkProfile(row({ companyName: "", phone: "9876543210" })).contact?.name, "Name not provided");
  assert.deepEqual(validateBulkRow(row({ companyName: "" })), ["This row has no data. Add at least one value."]);
  assert(validateBulkRow(row({ notes: "x".repeat(2001) })).length > 0);
});

test("duplicates cover CRM, India phone normalization, email casing, and the uploaded file", () => {
  const existing = emptyIndex(); existing.phones.add("919876543210"); existing.emails.add("saved@example.com");
  const analyzed = analyzeBulkRows([
    row({ phone: "98765 43210" }),
    row({ rowNumber: 3, companyName: "Email company", email: "SAVED@example.com" }),
    row({ rowNumber: 4, companyName: "New company", phone: "9123456789" }),
    row({ rowNumber: 5, companyName: "Different company", phone: "+91 9123456789" }),
    row({ rowNumber: 6, companyName: "new COMPANY" }),
  ], existing);
  assert.equal(analyzed[0].duplicateReasons.length, 1);
  assert.equal(analyzed[1].duplicateReasons.length, 1);
  assert.equal(analyzed[2].duplicateReasons.length, 0);
  assert.match(analyzed[3].duplicateReasons[0], /this upload/);
  assert.match(analyzed[4].duplicateReasons[0], /Company/);
  const corrected = analyzeBulkRows([row({ phone: "bad" }), row({ rowNumber: 3 })], emptyIndex());
  assert.equal(corrected[1].duplicateReasons.length, 0);
  const tamil = analyzeBulkRows([row({ companyName: "சிவன் Films" }), row({ rowNumber: 3, companyName: "தமிழ் Films" })], emptyIndex());
  assert.equal(tamil[1].duplicateReasons.length, 0, "Distinct Tamil company names stay distinct");
  const vowels = analyzeBulkRows([row({ companyName: "கிரி Films" }), row({ rowNumber: 3, companyName: "கீரி Films" })], emptyIndex());
  assert.equal(vowels[1].duplicateReasons.length, 0, "Tamil vowel marks are part of the company's identity");
});

test("additional mobile numbers are cleaned, validated, saved with the contact and exported", () => {
  const [multiple] = analyzeBulkRows([row({ contactName: "Kumar", phone: "9876543210", extraPhones: ["", "+91 98765 43210", "0422-4355666", "9123456789"] })], emptyIndex());
  assert.deepEqual(multiple.errors, []);
  assert.deepEqual(multiple.extraPhones, ["0422-4355666", "9123456789"], "Blank cells and repeats of the main number are dropped");
  const profile = bulkProfile(multiple);
  assert.deepEqual(profile.contact?.extraPhones, multiple.extraPhones);
  assert.deepEqual(savedExtraPhones(savedSalesProfile(profile)), multiple.extraPhones, "Numbers survive Data to Leads promotion");
  const [promoted] = analyzeBulkRows([row({ phone: "", extraPhones: ["9123456789", "9000000001"] })], emptyIndex());
  assert.equal(promoted.phone, "9123456789", "A blank main number uses the first additional number");
  assert.equal(promoted.whatsappNumber, "9123456789");
  assert.deepEqual(promoted.extraPhones, ["9000000001"]);
  const [invalid] = analyzeBulkRows([row({ phone: "9876543210", extraPhones: ["COIMBATORE"] })], emptyIndex());
  assert(invalid.errors.some(error => error.includes("Additional mobile number")));
  const [plain] = analyzeBulkRows([row({ phone: "9876543210", extraPhones: [""] })], emptyIndex());
  assert.equal("extraPhones" in plain, false);
  assert.equal("extraPhones" in bulkProfile(plain).contact!, false);
  assert.equal(bulkRowSchema.safeParse({ rowNumber: 2, extraPhones: Array(6).fill("9876543210") }).success, false);
  for (const legacy of [null, [], "x", {}, { contact: null }, { contacts: [] }, { contact: { extraPhones: "9" } }]) assert.deepEqual(savedExtraPhones(legacy), []);
  const csv = bulkResultsCsv([{ ...multiple, outcome: "FAILED", reason: "x" }]);
  assert(csv.includes('"Mobile Number 2","Mobile Number 3"') && csv.includes('"0422-4355666","9123456789"'));
});

test("WhatsApp offers only phone columns and keeps additional numbers", () => {
  const cells = (values: string[]) => ({ cells: Object.fromEntries(["Company", "Contact Number", "Office", "Joined", "Pin", "Mobile 3", "Mostly text"].map((header, index) => [header, values[index]])) });
  const rows = [cells(["Alpha", "9876543210", "0422-4355666", "12-05-2024", "620001", "", "9876543210"]), cells(["Beta", "N/A", "", "13-05-2024", "620002", "", "Salem"]), cells(["Gamma", "+91 91234 56789", "", "14-05-2024", "620003", "", "Trichy"])];
  assert.deepEqual(bulkPhoneColumns(Object.keys(rows[0].cells), rows), ["Contact Number", "Office", "Mobile 3"]);
  const [analyzed] = analyzeBulkRows([row({ phone: "9876543210", whatsappNumber: "9876543210", extraWhatsapps: ["", "+91 9876543210", "9123456789"] })], emptyIndex());
  assert.deepEqual(analyzed.errors, []);
  assert.deepEqual(analyzed.extraWhatsapps, ["9123456789"]);
  assert.deepEqual(savedExtraPhones(savedSalesProfile(bulkProfile(analyzed)), "extraWhatsapps"), ["9123456789"]);
  const [promoted] = analyzeBulkRows([row({ phone: "9876543210", extraWhatsapps: ["9123456789"] })], emptyIndex());
  assert.equal(promoted.whatsappNumber, "9123456789", "A blank WhatsApp cell uses the additional WhatsApp before the mobile fallback");
  assert.equal("extraWhatsapps" in promoted, false);
  assert(analyzeBulkRows([row({ whatsappNumber: "9876543210", extraWhatsapps: ["Salem"] })], emptyIndex())[0].errors.some(error => error.includes("Additional WhatsApp")));
  assert(bulkResultsCsv([{ ...analyzed, outcome: "FAILED", reason: "x" }]).includes('"WhatsApp Number 2"'));
});

test("additional emails are cleaned, validated and saved with the contact", () => {
  const [analyzed] = analyzeBulkRows([row({ contactName: "Kumar", email: "kumar@example.com", extraEmails: ["", "KUMAR@example.com", "Office@example.com"] })], emptyIndex());
  assert.deepEqual(analyzed.errors, []);
  assert.deepEqual(analyzed.extraEmails, ["Office@example.com"]);
  assert.deepEqual(savedExtraPhones(savedSalesProfile(bulkProfile(analyzed)), "extraEmails"), ["office@example.com"]);
  const [promoted] = analyzeBulkRows([row({ extraEmails: ["office@example.com"] })], emptyIndex());
  assert.equal(promoted.email, "office@example.com", "A blank main email uses the first additional email");
  assert.equal("extraEmails" in promoted, false);
  assert(analyzeBulkRows([row({ email: "a@example.com", extraEmails: ["bad"] })], emptyIndex())[0].errors.some(error => error.includes("additional email")));
  assert(bulkResultsCsv([{ ...analyzed, outcome: "FAILED", reason: "x" }]).includes('"Email 2"'));
});

test("additional contact persons become separate contacts of the same company", () => {
  const extraContacts = [{ name: "Ravi", phone: "9123456789" }, { name: "", phone: "" }, { name: "kumar", phone: "+91 9876543210" }, { name: "", phone: "0422-4355666" }];
  const [analyzed] = analyzeBulkRows([row({ contactName: "Kumar", phone: "9876543210", extraContacts })], emptyIndex());
  assert.deepEqual(analyzed.errors, []);
  assert.deepEqual(analyzed.extraContacts?.map(person => person.name), ["Ravi", ""], "Blank people and repeats of the main person are dropped");
  const profile = bulkProfile(analyzed);
  assert.deepEqual(profile.contacts.map(person => [person.name, person.phone, person.whatsappNumber]), [["Kumar", "9876543210", "9876543210"], ["Ravi", "9123456789", "9123456789"], ["Name not provided", "0422-4355666", "0422-4355666"]]);
  assert.equal(profile.primaryContactIndex, 0);
  assert.equal(savedSalesProfile(profile)?.contacts?.length, 3);
  const [withWhatsapp] = analyzeBulkRows([row({ contactName: "Kumar", phone: "9876543210", extraContacts: [
    { name: "Ravi", phone: "9123456789", whatsapp: "9000000001" }, { name: "Ravi", phone: "9123456789", whatsapp: "" }, { name: "Priya", phone: "", whatsapp: "9000000002" }, { name: "Kumar", phone: "9876543210", whatsapp: "9876543210" },
  ] })], emptyIndex());
  assert.deepEqual(withWhatsapp.errors, []);
  assert.deepEqual(bulkProfile(withWhatsapp).contacts.slice(1).map(person => [person.name, person.phone, person.whatsappNumber]), [["Ravi", "9123456789", "9000000001"], ["Priya", null, "9000000002"]]);
  assert(analyzeBulkRows([row({ extraContacts: [{ name: "Ravi", phone: "", whatsapp: "Salem" }] })], emptyIndex())[0].errors.length);
  const repeats = [{ name: "Kumar", phone: "9876543210", whatsapp: "9876543210" }, { name: "Ravi", phone: "", email: "Ravi@Example.com" }, { name: "Ravi", phone: "", email: "ravi@example.com" }, { name: "Ravi", phone: "", email: "ravi2@example.com" }];
  const [withEmail] = analyzeBulkRows([row({ contactName: "Kumar", phone: "9876543210", email: "kumar@example.com", extraContacts: repeats })], emptyIndex());
  assert.deepEqual(withEmail.errors, []);
  assert.deepEqual(bulkProfile(withEmail).contacts.map(person => [person.name, person.email]), [["Kumar", "kumar@example.com"], ["Ravi", "ravi@example.com"], ["Ravi", "ravi2@example.com"]]);
  assert(analyzeBulkRows([row({ extraContacts: [{ name: "Ravi", phone: "", email: "bad" }] })], emptyIndex())[0].errors.length);
  const sharedEmail = analyzeBulkRows([row({ companyName: "First", extraContacts: [{ name: "Ravi", phone: "", email: "ravi@example.com" }] }), row({ rowNumber: 3, companyName: "Second", email: "RAVI@example.com" })], emptyIndex());
  assert.match(sharedEmail[1].duplicateReasons[0], /Email.*this upload/);
  const [onlyExtra] = analyzeBulkRows([row({ companyName: "", extraContacts: [{ name: "Ravi", phone: "" }] })], emptyIndex());
  assert.deepEqual(onlyExtra.errors, []);
  assert.equal(bulkProfile(onlyExtra).contact?.name, "Ravi", "An extra person is primary when the main contact is blank");
  const repeated = analyzeBulkRows([row({ companyName: "First", extraContacts: [{ name: "Ravi", phone: "9123456789" }] }), row({ rowNumber: 3, companyName: "Second", phone: "9123456789" })], emptyIndex());
  assert.match(repeated[1].duplicateReasons[0], /this upload/);
  assert(analyzeBulkRows([row({ extraContacts: [{ name: "Ravi", phone: "Salem" }] })], emptyIndex())[0].errors.some(error => error.includes("contact person's number")));
  assert.equal(bulkRowSchema.safeParse({ rowNumber: 2, extraContacts: Array(6).fill({ name: "Ravi" }) }).success, false);
  assert(bulkResultsCsv([{ ...analyzed, outcome: "FAILED", reason: "x" }]).includes('"Contact Person 2","Contact Person 2 Mobile"'));
});

test("failed CSV contains all mapped values and neutralizes spreadsheet formulas", () => {
  const csv = bulkResultsCsv([{ ...row({ companyName: "=HYPERLINK(test)", notes: 'quoted,"note"' }), outcome: "FAILED", reason: "Invalid company" }]);
  assert(csv.includes("'=HYPERLINK(test)"));
  assert(csv.includes('quoted,""note""'));
  assert(csv.includes("whatsappNumber"));
});

test("bulk APIs parse XLSX/XLS/CSV and batch insert only new valid Data without modifying legacy records", async t => {
  const actor = { id: "executive", name: "Executive", email: "exec@example.com", role: "SALES_STAFF" as const, orgRole: "EXECUTIVE" as const, reportsToId: "manager", isActive: true };
  let activeUser = actor;
  const users = [actor, { ...actor, id: "manager", orgRole: "MANAGER", reportsToId: null }, { ...actor, id: "peer" }];
  type Company = { id: string; name: string; normalizedName: string; assignedStaffId: string; sheetOwnerId: string | null };
  const companies: Company[] = [
    { id: "existing", name: "Existing Company", normalizedName: "existing company", assignedStaffId: actor.id, sheetOwnerId: null },
    { id: "hidden", name: "Peer Company", normalizedName: "peer company", assignedStaffId: "peer", sheetOwnerId: "peer" },
  ];
  const contacts: Array<{ companyId: string; name: string; phone: string | null; whatsappNumber: string | null; email: string | null }> = [];
  const records: Array<{ ownerId: string; companyId: string; folderId: string; payload: Record<string, unknown> }> = [];
  let lockCount = 0, writeCalls = 0, signedIn = true;
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => { Reflect.set(target, key, original); });
  };
  const folder = { id: "folder", name: "New folder", ownerId: actor.id };
  const matchesOwner = (owner: unknown) => typeof owner === "string" ? owner === actor.id : !owner || (owner as { in: string[] }).in.includes(actor.id);
  stub(prisma.dataFolder, "findFirst", async ({ where }: { where: { id: string; ownerId: unknown } }) => where.id === folder.id && matchesOwner(where.ownerId) ? folder : null);
  stub(prisma.dataFolder, "findMany", async ({ where }: { where: { ownerId: unknown } }) => matchesOwner(where.ownerId) ? [folder] : []);
  stub(prisma.dataFolder, "create", async ({ data }: { data: typeof folder }) => ({ ...data, id: folder.id }));
  stub(prisma.dataRecord, "findMany", async ({ where }: { where: { folderId?: string; ownerId: unknown; company: unknown } }) => {
    assert(matchesOwner(where.ownerId), "Data listing must retain the reporting scope");
    assert(where.company, "Data listing must retain company access restrictions");
    return records.filter(record => !where.folderId || record.folderId === where.folderId).map(record => ({ ...record, owner: { name: actor.name }, company: companies.find(company => company.id === record.companyId) }));
  });
  stub(prisma.user, "findUnique", async () => activeUser);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma.company, "findMany", async ({ where }: { where: unknown }) => {
    assert(JSON.stringify(where).includes("executive"), "Duplicate checks enforce reporting access");
    return companies.filter(company => company.assignedStaffId === actor.id);
  });
  stub(prisma.contact, "findMany", async () => contacts);
  stub(prisma.lead, "findMany", async () => []);
  stub(prisma, "$transaction", async (fn: (db: typeof prisma) => unknown) => fn(prisma));
  stub(prisma, "$queryRaw", async () => { lockCount++; return [{ locked: "" }]; });
  stub(prisma.company, "createMany", async ({ data }: { data: Company[] }) => { writeCalls++; companies.push(...data); return { count: data.length }; });
  stub(prisma.contact, "createMany", async ({ data }: { data: typeof contacts }) => { writeCalls++; contacts.push(...data); return { count: data.length }; });
  stub(prisma.dataRecord, "createMany", async ({ data }: { data: typeof records }) => { writeCalls++; records.push(...data); return { count: data.length }; });
  stub(prisma.importBatch, "create", async ({ data }: { data: Record<string, unknown> }) => ({ id: "batch", ...data }));
  for (const model of [prisma.company, prisma.contact, prisma.lead]) {
    stub(model, "update", async () => { throw new Error("Bulk import must never update old records"); });
    stub(model, "create", async () => { throw new Error("Use batch insertion"); });
  }
  async function call(handler: (request: Request) => Promise<Response>, request: Request) {
    const token = await signSessionToken({ ...actor, sub: actor.id });
    return workAsyncStorage.run({ route: "/api/data/bulk-import" }, () => workUnitAsyncStorage.run({
      type: "request", phase: "render", cookies: { get: (name: string) => signedIn && name === SESSION_COOKIE_NAME ? { value: token } : undefined },
    }, () => handler(request)));
  }
  const request = (body: unknown) => new Request("http://localhost/api/data/bulk-import", { method: "POST", body: JSON.stringify(body && typeof body === "object" && !Array.isArray(body) ? { folderId: folder.id, ...body } : body) });
  for (const invalid of [null, [], { action: "INVALID" }]) {
    assert.equal((await call(uploadData, request(invalid))).status, 400, "Malformed payloads are client errors");
  }
  for (const extension of ["xlsx", "xls", "csv"] as const) {
    const book = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([]);
    XLSX.utils.sheet_add_aoa(sheet, [["Directory title"]], { origin: "B2" });
    XLSX.utils.sheet_add_aoa(sheet, [["Business Name", "Mail ID", "Member Name"], ["New Company", "new@example.com", "Test Person"]], { origin: "B7" });
    sheet["!merges"] = [XLSX.utils.decode_range("B2:D2")];
    XLSX.utils.book_append_sheet(book, sheet, "Companies");
    const bytes = XLSX.write(book, { type: "buffer", bookType: extension === "xls" ? "biff8" : extension });
    const form = new FormData(); form.append("file", new File([bytes], `sample.${extension}`));
    const response = await call(parseFile, new Request("http://localhost/api/data/bulk-import/parse", { method: "POST", body: form }));
    assert.equal(response.status, 200, extension);
    const data = await response.json(); assert.equal(data.suggestedMapping.companyName, "Business Name"); assert.equal(data.rows[0].cells["Mail ID"], "new@example.com");
    assert.equal(data.suggestedMapping.contactName, "Member Name");
    assert.equal(data.rows.length, 1, "Workbook title and blank rows are excluded from imported records");
    if (extension !== "csv") assert.equal(data.headerRow, 7);
  }
  const values = [
    row({ companyName: "Existing Company" }),
    row({ rowNumber: 3, companyName: "New Company", email: "new@example.com", contactName: "New Person", phone: "9876543210", extraPhones: ["9123456780"] }),
    row({ rowNumber: 4, companyName: "Bad Company", email: "invalid" }),
    row({ rowNumber: 5, companyName: "new COMPANY" }),
    row({ rowNumber: 6, companyName: "Peer Company" }),
  ];
  for (const action of ["PREVIEW", "COMMIT"]) {
    assert.equal((await call(uploadData, request({ action, fileName: "x.csv", rows: [row()], folderId: undefined }))).status, 400, "Folder required");
    assert.equal((await call(uploadData, request({ action, fileName: "x.csv", rows: [row()], folderId: "peer-folder" }))).status, 404, "Inaccessible folder rejected");
  }
  assert.equal(writeCalls, 0, "Rejected folders cannot create records");
  const created = await call(createFolder, request({ name: "  New folder  ", ownerId: "peer" }));
  assert.equal(created.status, 201);
  assert.equal((await created.json()).folder.ownerId, actor.id, "Folder ownership comes from session");
  const preview = await call(uploadData, request({ action: "PREVIEW", fileName: "sample.xlsx", rows: values }));
  assert.equal(preview.status, 200); assert.equal(writeCalls, 0);
  const previewData = await preview.json();
  assert.equal(previewData.rows[4].duplicateReasons.length, 0, "Peer company details are outside this account's duplicate review");
  const committed = await call(uploadData, request({ action: "COMMIT", fileName: "sample.xlsx", rows: values }));
  assert.equal(committed.status, 201);
  const report = await committed.json();
  assert.deepEqual(report.results.map((result: { outcome: string }) => result.outcome), ["SKIPPED", "IMPORTED", "FAILED", "SKIPPED", "IMPORTED"]);
  assert.equal(records.length, 2); assert.equal(contacts.length, 1); assert.equal(writeCalls, 3);
  assert.equal(contacts[0].whatsappNumber, "9876543210", "New contacts save the mobile fallback to the database");
  assert.equal((records[0].payload.contact as { whatsappNumber: string }).whatsappNumber, "9876543210", "Saved Data payload also includes WhatsApp");
  assert.equal("extraPhones" in contacts[0], false, "The Contact table has no additional-number column");
  assert.deepEqual(savedExtraPhones(records[0].payload), ["9123456780"]);
  assert.equal(records[0].folderId, folder.id, "Every imported row belongs to the selected folder");
  assert.equal(records[0].ownerId, actor.id); assert(savedSalesProfile(records[0].payload));
  assert.equal(companies[0].name, "Existing Company"); assert.equal(lockCount, 1);
  const retry = await call(uploadData, request({ action: "COMMIT", fileName: "sample.xlsx", rows: [values[1]] }));
  assert.equal((await retry.json()).results[0].outcome, "SKIPPED", "Commit rechecks duplicates after an earlier commit");
  assert.equal(records.length, 2);
  for (const viewer of [actor, users[1], users[2], { ...actor, id: "junior", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: actor.id }]) {
    activeUser = viewer as typeof actor;
    const foldersResponse = await call(listFolders, new Request("http://localhost/api/data/folders"));
    const visible = viewer.id === actor.id || viewer.id === "manager";
    assert.equal((await foldersResponse.json()).folders.length, visible ? 1 : 0, `${viewer.id}: folder visibility`);
    const dataResponse = await call(listData, new Request(`http://localhost/api/data?folderId=${folder.id}&search=New`));
    assert.equal(dataResponse.status, visible ? 200 : 404, `${viewer.id}: folder data access`);
    if (visible) assert.equal((await dataResponse.json()).records.length, 2);
    const ownResponse = await call(listFolders, new Request("http://localhost/api/data/folders?own=true"));
    assert.equal((await ownResponse.json()).folders.length, viewer.id === actor.id ? 1 : 0, "Import picker contains only own folders");
  }
  activeUser = actor;
  const beforeReuseCompanies = companies.length, beforeReuseContacts = contacts.length;
  const reusePayload = { action: "PREVIEW", fileName: "sample.xlsx", rows: [values[0]], reuseExisting: true };
  const reusePreview = await call(uploadData, request(reusePayload));
  assert.equal(reusePreview.status, 200);
  assert.equal((await reusePreview.json()).rows[0].duplicateReasons.length, 0, "Existing CRM companies can be previewed for an empty folder");
  const reused = await call(uploadData, request({ ...reusePayload, action: "COMMIT" }));
  assert.equal(reused.status, 201);
  assert.equal((await reused.json()).results[0].outcome, "IMPORTED");
  assert.equal(records.at(-1)?.companyId, "existing", "Folder Data reuses the existing company ID");
  assert.equal(companies.length, beforeReuseCompanies, "No duplicate company is created");
  assert.equal(contacts.length, beforeReuseContacts, "Existing company contacts are preserved");
  const replay = await call(uploadData, request({ ...reusePayload, action: "COMMIT" }));
  const replayRow = (await replay.json()).results[0];
  assert.equal(replayRow.outcome, "SKIPPED");
  assert.match(replayRow.reason, /selected folder/, "Reusing an existing company is idempotent within the folder");
  records.splice(records.findIndex(record => record.companyId === "existing"), 1);
  const restored = await call(uploadData, request({ ...reusePayload, action: "COMMIT" }));
  assert.equal((await restored.json()).results[0].outcome, "IMPORTED", "Deleting Data does not prevent reimport when the company still exists");
  assert.equal(companies.length, beforeReuseCompanies);
  const invalidReuse = await call(uploadData, request({ ...reusePayload, action: "COMMIT", rows: [row({ companyName: "Existing Company", email: "invalid" })] }));
  assert.equal((await invalidReuse.json()).results[0].outcome, "FAILED", "Reuse never bypasses row validation");
  const badRows = Array.from({ length: 101 }, (_, index) => row({ rowNumber: index + 1 }));
  const landline = row({ companyName: "Landline Import Test", phone: "0422-4355666" });
  const landlineImport = await call(uploadData, request({ action: "COMMIT", fileName: "landlines.csv", rows: [landline] }));
  assert.equal(landlineImport.status, 201);
  assert.equal((await landlineImport.json()).results[0].outcome, "IMPORTED");
  assert.equal(contacts.at(-1)?.phone, landline.phone);
  const beforePeople = contacts.length;
  const people = await call(uploadData, request({ action: "COMMIT", fileName: "people.csv", rows: [row({ companyName: "Two People Test", contactName: "Main Person", phone: "9000000011", whatsappNumber: "9000000011", extraWhatsapps: ["9000000013"], email: "main@example.com", extraEmails: ["main2@example.com"], extraContacts: [{ name: "Second Person", phone: "9000000012", email: "second@example.com" }] })] }));
  assert.equal((await people.json()).results[0].outcome, "IMPORTED");
  const savedPeople = contacts.slice(beforePeople) as unknown as { name: string; companyId: string; isPrimary: boolean }[];
  assert.deepEqual(savedPeople.map(person => [person.name, person.isPrimary]), [["Main Person", true], ["Second Person", false]]);
  assert.equal("extraEmails" in savedPeople[0], false);
  assert.equal((savedPeople[1] as unknown as { email: string }).email, "second@example.com");
  assert.deepEqual(savedExtraPhones(records.at(-1)?.payload, "extraEmails"), ["main2@example.com"]);
  assert.equal("extraWhatsapps" in savedPeople[0], false, "The Contact table has no additional WhatsApp column");
  assert.deepEqual(savedExtraPhones(records.at(-1)?.payload, "extraWhatsapps"), ["9000000013"]);
  assert.equal(savedPeople[0].companyId, savedPeople[1].companyId);
  const missingNames = [
    row({ rowNumber: 30, companyName: "", contactName: "", phone: "9123456701" }),
    row({ rowNumber: 31, companyName: "", city: "Salem" }),
    row({ rowNumber: 32, companyName: "" }),
  ];
  const missingPreview = await call(uploadData, request({ action: "PREVIEW", fileName: "missing.xlsx", rows: missingNames }));
  assert.deepEqual((await missingPreview.json()).rows.map((entry: { errors: string[] }) => entry.errors.length), [0, 0, 1]);
  const missingImport = await call(uploadData, request({ action: "COMMIT", fileName: "missing.xlsx", rows: missingNames }));
  assert.deepEqual((await missingImport.json()).results.map((entry: { outcome: string }) => entry.outcome), ["IMPORTED", "IMPORTED", "FAILED"]);
  const unnamed = companies.filter(company => company.name === "Company not provided");
  assert.equal(unnamed.length, 2);
  assert.notEqual(unnamed[0].normalizedName, unnamed[1].normalizedName, "Unnamed rows remain separate companies");
  assert.equal(contacts.at(-1)?.name, "Name not provided");
  assert.equal(records.at(-1)?.payload.companyName, "Company not provided");
  assert.equal((await call(uploadData, request({ action: "COMMIT", fileName: "large.csv", rows: badRows }))).status, 400);
  signedIn = false;
  assert.equal((await call(uploadData, request({ action: "PREVIEW", fileName: "x.csv", rows: [row()] }))).status, 401);
  signedIn = true;
  activeUser = { ...actor, role: "DELIVERY_STAFF" as typeof actor.role };
  assert.equal((await call(uploadData, request({ action: "COMMIT", fileName: "x.csv", rows: [row()] }))).status, 403);
});
