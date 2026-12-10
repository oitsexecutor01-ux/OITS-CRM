import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { GET as listData, POST as createData } from "../src/app/api/data/route";
import { POST as toLead } from "../src/app/api/data/[id]/to-lead/route";
import { POST as toEnquiry } from "../src/app/api/leads/[id]/convert/route";
import { PATCH as updateEnquiry } from "../src/app/api/enquiries/[id]/route";
import { GET as listEnquiries } from "../src/app/api/enquiries/route";
import { PATCH as updateLead } from "../src/app/api/leads/[id]/route";
import { POST as createClient } from "../src/app/api/clients/route";
import { POST as toClient } from "../src/app/api/enquiries/[id]/convert-client/route";
import { LEAD_PIPELINE, leadPipelineStage } from "../src/lib/sales-flow-client";
import { ENQUIRY_STAGES } from "../src/lib/utils";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
// In-memory Prisma fixtures hydrate heterogeneous nested relations.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
function matches(row: Row | null, where: Row): boolean {
  if (!row) return false;
  return Object.entries(where).every(([key, condition]) => {
    if (condition === undefined) return true;
    if (key === "AND") return condition.every((part: Row) => matches(row, part));
    if (key === "OR") return condition.some((part: Row) => matches(row, part));
    if (condition === null || typeof condition !== "object") return row[key] === condition;
    if ("in" in condition) return condition.in.includes(row[key]);
    if ("equals" in condition) return row[key]?.toLowerCase() === condition.equals.toLowerCase();
    if ("contains" in condition) return row[key]?.toLowerCase().includes(condition.contains.toLowerCase());
    return matches(row[key], condition);
  });
}

test("Data → Lead → Enquiry → Repeat → Lead → Won → Client preserves form fields and team boundaries", async (t) => {
  const users = [
    { id: "manager", orgRole: "MANAGER", reportsToId: "hr" },
    { id: "executive", orgRole: "EXECUTIVE", reportsToId: "manager" },
    { id: "peer", orgRole: "EXECUTIVE", reportsToId: "manager" },
    { id: "ae", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "executive" },
    { id: "hr", orgRole: "HR", reportsToId: "gm" },
    { id: "gm", orgRole: "GENERAL_MANAGER", reportsToId: "founder" },
    { id: "founder", orgRole: "FOUNDER", reportsToId: null },
    { id: "ceo", orgRole: "CEO", reportsToId: null },
    { id: "director", orgRole: "DIRECTOR", reportsToId: null },
  ].map(user => ({ ...user, role: "SALES_STAFF" as const, name: user.id, email: `${user.id}@test.invalid`, isActive: true }));
  let actor = users[1];
  let remainingConflicts = 0;
  let transactionAttempts = 0;
  let transactionOptions: { timeout?: number; maxWait?: number; isolationLevel?: string } | undefined;
  const companies: Row[] = [], records: Row[] = [], leads: Row[] = [], enquiries: Row[] = [], contacts: Row[] = [], clients: Row[] = [], activities: Row[] = [], handoffs: Row[] = [];
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => { Reflect.set(target, key, original); });
  };
  stub(prisma.followUp, "updateMany", async () => ({ count: 0 }));
  stub(prisma.appointment, "updateMany", async () => ({ count: 0 }));
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => unknown, options?: typeof transactionOptions) => {
    transactionOptions = options;
    transactionAttempts++;
    if (remainingConflicts > 0) {
      remainingConflicts--;
      throw new Prisma.PrismaClientKnownRequestError("Serialization conflict", { code: "P2034", clientVersion: "6.19.3" });
    }
    return fn(prisma);
  });
  const hydrate = (kind: string, row: Row): Row => {
    if (kind === "company") return { ...row, contacts: contacts.filter(c => c.companyId === row.id), client: clients.find(c => c.companyId === row.id) || null };
    const company = companies.find(c => c.id === row.companyId);
    return { ...row, ...(company ? { company: hydrate("company", company) } : {}),
      ...(kind === "lead" ? { activities: activities.filter(a => a.leadId === row.id) } : {}),
      ...(kind === "dataRecord" ? { lead: leads.find(l => l.id === row.leadId) || null } : {}),
      ...(kind === "enquiry" ? { client: clients.find(c => c.sourceEnquiryId === row.id) || null, handoffs: handoffs.filter(h => h.enquiryId === row.id), quotations: [] } : {}),
    };
  };
  const tables = { company: companies, dataRecord: records, lead: leads, enquiry: enquiries, contact: contacts, client: clients, activity: activities, deliveryHandoff: handoffs, handoffHistory: [] as Row[] };
  for (const [kind, rows] of Object.entries(tables)) {
    const delegate = Reflect.get(prisma, kind);
    stub(delegate, "create", async ({ data }: Row) => {
      const row = { id: `${kind}-${rows.length + 1}`, sheetOwnerId: null, branchId: null, leadId: null, profile: {}, stage: "NEW", notes: null, convertedEnquiryId: null, ...data };
      rows.push(row); return hydrate(kind, row);
    });
    for (const method of ["findUnique", "findFirst", "findUniqueOrThrow"]) stub(delegate, method, async ({ where }: Row) => {
      const row = rows.find(row => matches(hydrate(kind, row), where)); return row ? hydrate(kind, row) : null;
    });
    stub(delegate, "findMany", async ({ where = {} }: Row = {}) => rows.map(row => hydrate(kind, row)).filter(row => matches(row, where)));
    stub(delegate, "count", async ({ where = {} }: Row = {}) => rows.filter(row => matches(hydrate(kind, row), where)).length);
    stub(delegate, "update", async ({ where, data }: Row) => {
      const row = rows.find(row => matches(hydrate(kind, row), where)); assert(row, `Missing ${kind}`);
      Object.assign(row, data); return hydrate(kind, row);
    });
    stub(delegate, "updateMany", async ({ where, data }: Row) => {
      let count = 0; for (const row of rows) if (matches(hydrate(kind, row), where)) { Object.assign(row, data); count++; } return { count };
    });
  }
  async function call(handler: (request: Request, context: { params: Promise<{ id: string }> }) => Promise<Response>, path: string, body?: Row, method = "POST") {
    const token = await signSessionToken({ ...actor, sub: actor.id });
    const id = path.split("/")[1];
    return workAsyncStorage.run({ route: path }, () => workUnitAsyncStorage.run({
      type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined },
    }, () => handler(new Request(`http://localhost/api/${path}`, body ? { method, body: JSON.stringify(body) } : { method: "GET" }), { params: Promise.resolve({ id }) })));
  }
  const location = { address: "23 Main Road", city: "Salem", state: "Tamil Nadu", postalCode: "636001", country: "India", latitude: 11.67, longitude: 78.14 };
  const profile = { contact: { name: "Scanned Person", jobTitle: "Director", phone: "9876543210", email: "scan@example.com" }, website: "https://example.com", mode: "NEW_COMPANY", companyName: "Repeat Business", service: "Advertising Film", quotedAmount: 55000, agreedScope: "One corporate film", acceptedQuoteRef: "SF-123", kickoffDate: "2026-12-10", targetDeliveryDate: "2026-12-20", location };
  let response = await call(createData, "data", profile);
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  assert.equal(transactionOptions?.timeout, 30000, "Contact/location saves allow time for remote database round trips");
  assert.equal(transactionOptions?.maxWait, 10000);
  assert.equal(transactionOptions?.isolationLevel, "Serializable", "Company, contact, location and Data still save atomically");
  assert.equal(clients.length, 0, "Saving Data must not prematurely create a client");
  assert.equal(leads.length, 0);
  assert.deepEqual(records[0].payload.location, location);
  assert.equal(companies[0].latitude, location.latitude);
  assert.equal(records[0].ownerId, actor.id);
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].consentStatus, "PENDING");
  assert.equal(companies[0].website, profile.website);
  contacts.unshift({ id: "legacy-primary", branchId: null, companyId: companies[0].id, name: "Another Person", phone: profile.contact.phone, isPrimary: true });
  const recordId = records[0].id;
  for (const user of [users[2], users[3]]) {
    actor = user;
    assert.deepEqual((await (await call(listData, "data")).json()).records, []);
    assert.equal((await call(toLead, `data/${recordId}/to-lead`, {})).status, 404);
  }
  actor = users[0];
  const teamData = (await (await call(listData, "data")).json()).records;
  assert.equal(teamData.length, 1, "Manager sees their team's data");
  assert.equal(teamData[0].canManage, true, "The upper member receives the same action permission used by the Data UI");
  assert.equal((await call(toLead, `data/${recordId}/to-lead`, {})).status, 200, "Manager can promote an Executive's Data");
  assert.equal(activities.find(activity => activity.fromStage === "DATA")?.staffId, users[0].id, "History records the superior who performed the action");
  for (const superior of users.slice(4)) {
    actor = superior;
    const visible = (await (await call(listData, "data")).json()).records;
    assert.equal(visible[0].canManage, true, `${superior.orgRole} can manage Executive Data`);
    assert.equal((await call(toLead, `data/${recordId}/to-lead`, {})).status, 200, `${superior.orgRole} can use Go to Lead without creating duplicates`);
  }
  assert.equal(records[0].ownerId, users[1].id, "Upper-level actions preserve the Executive's Data ownership");
  actor = users[1];
  assert.equal((await call(toLead, `data/${recordId}/to-lead`, {})).status, 200);
  assert.equal(leads.length, 1, "Repeated Go to Lead must not duplicate");
  assert.equal(leads[0].assignedStaffId, actor.id);
  assert.equal(leads[0].contactName, profile.contact.name);
  assert.equal(leads[0].email, profile.contact.email);
  assert.equal(contacts.length, 2, "Promotion reuses the selected scanned contact, even if another primary exists");
  const firstLead = leads[0];
  const originalEmail = firstLead.email;
  const originalProfile = structuredClone(firstLead.profile);
  // Imported data can have legacy fields which should not block a stage-only edit.
  firstLead.email = "legacy-import-without-valid-email";
  remainingConflicts = 1;
  const stageAttempts = transactionAttempts;
  response = await call(updateLead, `leads/${firstLead.id}`, { status: "PROPOSAL_SENT" }, "PATCH");
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  assert.equal(transactionAttempts - stageAttempts, 2, "Stage changes retry rolled-back conflicts");
  assert.equal(firstLead.status, "PROPOSAL_SENT");
  assert.equal(firstLead.email, "legacy-import-without-valid-email", "Stage-only edits preserve existing contact fields");
  assert.deepEqual(firstLead.profile, originalProfile);
  firstLead.email = originalEmail;
  for (const status of ["QUALIFIED", "QUOTATION"]) {
    response = await call(updateLead, `leads/${firstLead.id}`, { ...firstLead, status }, "PATCH");
    assert.equal(response.status, 200);
  }
  assert.equal(activities.filter(a => a.leadId === firstLead.id && a.type === "STAGE_CHANGE").length, 4);
  const proposal = { title: "Advertising Film Project", service: profile.service, requirement: profile.agreedScope, quotedAmount: 55000 };
  // Assigned Lead access governs conversion even when its shared Company is
  // assigned to another executive. Reuse the linked company instead of duplicating it.
  const originalCompanyOwner = companies[0].assignedStaffId;
  const originalSheetOwner = companies[0].sheetOwnerId;
  companies[0].assignedStaffId = users[2].id;
  companies[0].sheetOwnerId = null;
  const companyCount = companies.length;
  remainingConflicts = 1;
  const conversionAttempts = transactionAttempts;
  response = await call(toEnquiry, `leads/${firstLead.id}/convert`, proposal);
  assert.equal(transactionAttempts - conversionAttempts, 2, "Enquiry conversion retries rolled-back conflicts");
  assert.equal(companies.length, companyCount, "Conversion reuses the Lead's linked Company");
  companies[0].assignedStaffId = originalCompanyOwner;
  companies[0].sheetOwnerId = originalSheetOwner;
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  assert.equal(enquiries.length, 1); assert.equal(companies.length, 1);
  assert.equal(firstLead.status, "CONVERTED");
  assert.equal(enquiries[0].stage, "NEW");
  assert.equal(contacts.find(contact => contact.id === enquiries[0].contactId)?.name, profile.contact.name, "A shared phone cannot select another person");
  assert.deepEqual(enquiries[0].profile, records[0].payload);
  response = await call(updateEnquiry, `enquiries/${enquiries[0].id}`, { currency: "USD" }, "PATCH");
  assert.equal(response.status, 200);
  for (const stage of ["PROPOSAL_SENT", "QUALIFIED", "QUOTATION", "NEGOTIATION", "QUALIFIED", "NEGOTIATION", "QUOTATION", "NEGOTIATION", "WON", "REPEAT", "REPEAT", "WON", "REPEAT"]) {
    const beforeStage: string = enquiries[0].stage;
    const previousHistory = activities.filter(a => a.enquiryId === enquiries[0].id && a.summary.startsWith("Stage moved from")).length;
    remainingConflicts = 1;
    const attemptsBeforeStage = transactionAttempts;
    response = await call(updateEnquiry, `enquiries/${enquiries[0].id}`, { stage }, "PATCH");
    assert.equal(response.status, 200, JSON.stringify(await response.json()));
    assert.equal(enquiries[0].stage, stage);
    assert.equal(transactionAttempts - attemptsBeforeStage, 2, `${beforeStage} → ${stage} retries a rolled-back conflict`);
    assert.equal(activities.filter(a => a.enquiryId === enquiries[0].id && a.summary.startsWith("Stage moved from")).length, previousHistory + (beforeStage === stage ? 0 : 1), "Stage history is recorded once");
    assert.equal(enquiries[0].currency, "USD", "A stage-only update must preserve the quoted currency");
  }
  response = await call(updateEnquiry, `enquiries/${enquiries[0].id}`, { notes: "Updated repeat notes" }, "PATCH");
  assert.equal(response.status, 200);
  assert.equal(enquiries[0].stage, "REPEAT", "A notes-only update must preserve the stage");
  assert.equal(enquiries[0].currency, "USD");
  response = await call(listEnquiries, "enquiries?stage=INVALID");
  assert.equal(response.status, 400, "Invalid stage filters must be rejected before querying Prisma");
  assert.equal(leads.length, 2, "Repeat toggles must reuse the same new lead");
  assert.equal(enquiries.length, 1, "Original enquiry history survives Repeat");
  const repeatHistory = activities.find(a => a.enquiryId === enquiries[0].id && a.summary.includes("returned to Leads"));
  assert(repeatHistory);
  assert.equal(leads[1].status, "NEW"); assert.equal(leads[1].repeatFromId, enquiries[0].id);
  assert.equal(leads[1].assignedStaffId, actor.id);
  assert.equal(leads[1].profile.acceptedQuoteRef, profile.acceptedQuoteRef);
  assert.equal((await call(toClient, `enquiries/${enquiries[0].id}/convert-client`, {})).status, 400, "Repeat is not a won deal");
  response = await call(toEnquiry, `leads/${leads[1].id}/convert`, proposal);
  assert.equal(response.status, 201);
  assert.equal(repeatHistory.enquiryId, enquiries[0].id, "Converting a repeat lead must not move the original enquiry history");
  const next = enquiries[1];
  assert.equal((await call(updateEnquiry, `enquiries/${next.id}`, { stage: "WON" }, "PATCH")).status, 200);
  actor = users[2];
  assert.equal((await call(toClient, `enquiries/${next.id}/convert-client`, {})).status, 404);
  actor = users[1];
  remainingConflicts = 1;
  const clientConversionAttempts = transactionAttempts;
  response = await call(toClient, `enquiries/${next.id}/convert-client`, {});
  assert.equal(transactionAttempts - clientConversionAttempts, 2, "Client conversion retries rolled-back conflicts");
  assert.equal(transactionOptions?.timeout, 60000, "Client and delivery handoff writes allow remote database round trips");
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  assert.equal(clients.length, 1); assert.equal(companies.length, 1);
  assert.equal(clients[0].acceptedQuoteRef, profile.acceptedQuoteRef);
  assert.equal(clients[0].agreedScope, profile.agreedScope);
  assert.equal(clients[0].quotedAmount, profile.quotedAmount);
  assert.equal(clients[0].kickoffDate.toISOString().slice(0, 10), profile.kickoffDate);
  assert.equal(clients[0].targetDeliveryDate.toISOString().slice(0, 10), profile.targetDeliveryDate);
  assert.equal(handoffs[0].acceptedQuoteRef, profile.acceptedQuoteRef);
  assert.equal((await call(toClient, `enquiries/${next.id}/convert-client`, {})).status, 409);
  assert.equal(clients.length, 1); assert.equal(handoffs.length, 1);
  response = await call(createClient, "clients", { ...profile, companyName: "Direct Scanned Client" });
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  const directClient = clients[1];
  const directContact = contacts.find(contact => contact.id === directClient.primaryContactId);
  assert.equal(directContact?.name, profile.contact.name);
  assert.equal(directContact?.phone, profile.contact.phone);
  assert.equal(directContact?.consentStatus, "PENDING");

  // One company, multiple people, with the second person selected as primary.
  const multi = {
    ...profile, companyName: "Multiple People Company",
    contact: { name: "Ignored Alias", phone: "9999999999" },
    contacts: [
      { name: "Director One", jobTitle: "Director", phone: "9876543210", email: "one@example.com" },
      { name: "Purchase Two", jobTitle: "Purchase Manager", phone: "9876543210", email: "two@example.com" },
    ], primaryContactIndex: 1,
  };
  const beforeCompanies = companies.length;
  response = await call(createData, "data", multi);
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  assert.equal(companies.length, beforeCompanies + 1, "Every person shares one new company");
  const multiRecord = records.at(-1)!;
  const people = contacts.filter(contact => contact.companyId === multiRecord.companyId);
  assert.equal(people.length, 2);
  assert.equal(multiRecord.payload.contacts.length, 2);
  assert.equal(multiRecord.payload.contact.name, "Purchase Two", "The legacy contact alias always points to the selected primary");
  assert.equal(multiRecord.payload.primaryContactIndex, 1);
  assert.deepEqual(people.filter(person => person.isPrimary).map(person => person.name), ["Purchase Two"]);
  response = await call(createData, "data", { ...multi, primaryContactIndex: 0 });
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  assert.equal(companies.length, beforeCompanies + 1);
  assert.equal(contacts.filter(contact => contact.companyId === multiRecord.companyId).length, 2, "Resaving the same people reuses their contact records");
  assert.deepEqual(contacts.filter(contact => contact.companyId === multiRecord.companyId && contact.isPrimary).map(person => person.name), ["Director One"]);
  assert.equal((await call(toLead, `data/${multiRecord.id}/to-lead`, {})).status, 200);
  const multiLead = leads.at(-1)!;
  assert.equal(multiLead.contactName, "Purchase Two", "An original Data record keeps its selected person after a later company primary change");
  assert.equal((await call(toLead, `data/${multiRecord.id}/to-lead`, {})).status, 200);
  assert.equal(contacts.filter(contact => contact.companyId === multiRecord.companyId).length, 2, "Promotion never duplicates the stored people");
  response = await call(toEnquiry, `leads/${multiLead.id}/convert`, { ...proposal, contactId: directContact!.id });
  assert.equal(response.status, 400, "A contact from another company cannot be selected");
  assert.equal(multiLead.status, "NEW");
  response = await call(toEnquiry, `leads/${multiLead.id}/convert`, { ...proposal, contactId: people[0].id });
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  const multiEnquiry = enquiries.at(-1)!;
  assert.equal(multiEnquiry.contactId, people[0].id, "An enquiry can select a different person at the same company");
  assert.equal(multiEnquiry.profile.contacts.length, 2);
  await call(updateEnquiry, `enquiries/${multiEnquiry.id}`, { stage: "WON" }, "PATCH");
  response = await call(toClient, `enquiries/${multiEnquiry.id}/convert-client`, {});
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  assert.equal(clients.at(-1)!.primaryContactId, people[0].id);
  assert.equal(contacts.filter(contact => contact.companyId === multiRecord.companyId).length, 2, "Client conversion retains every person");
  response = await call(createClient, "clients", { ...multi, companyName: "Multiple Direct Client" });
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  const multiClient = clients.at(-1)!;
  const clientPeople = contacts.filter(contact => contact.companyId === multiClient.companyId);
  assert.equal(clientPeople.length, 2);
  assert.equal(clientPeople.find(person => person.id === multiClient.primaryContactId)?.name, "Purchase Two");
  const beforeInvalid = companies.length;
  response = await call(createData, "data", { ...multi, companyName: "Invalid Index Company", primaryContactIndex: 20 });
  assert.equal(response.status, 400);
  assert.equal(companies.length, beforeInvalid, "Invalid primary selection is rejected before database writes");

  const campaign = { id: "single-data-campaign", ownerId: actor.id };
  stub(prisma.campaign, "findFirst", async ({ where }: Row) => matches(campaign, where) ? campaign : null);
  const beforeCampaignAdd = records.length;
  response = await call(createData, "data", { ...multi, companyName: "Campaign Single Entry", campaignId: campaign.id });
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  assert.equal(records.length, beforeCampaignAdd + 1);
  assert.deepEqual(records.at(-1)!.campaigns, { create: { campaignId: campaign.id } }, "Campaign membership is a nested write in the Data creation transaction");
  assert.equal(records.at(-1)!.payload.campaignId, undefined, "Campaign routing is not stored in the reusable Data profile");
  const beforeDenied = { companies: companies.length, records: records.length, contacts: contacts.length };
  actor = users[2];
  response = await call(createData, "data", { ...multi, companyName: "Denied Campaign Entry", campaignId: campaign.id });
  assert.equal(response.status, 404, "Peers cannot add Data to an inaccessible campaign");
  assert.deepEqual({ companies: companies.length, records: records.length, contacts: contacts.length }, beforeDenied, "Campaign access is checked before any writes");
  response = await call(createData, "data", { ...multi, campaignId: "" });
  assert.equal(response.status, 400, "An invalid campaign cannot silently save unlinked Data");
});

test("visible pipeline order and legacy lead mappings retain old records", () => {
  assert.deepEqual(LEAD_PIPELINE.map(s => s.key), ["NEW", "PROPOSAL_SENT", "QUALIFIED", "QUOTATION"]);
  assert.deepEqual(ENQUIRY_STAGES.map(s => s.key), ["NEW", "PROPOSAL_SENT", "QUALIFIED", "QUOTATION", "NEGOTIATION", "WON", "REPEAT"]);
  assert.equal(leadPipelineStage("CONTACTED"), "PROPOSAL_SENT");
  assert.equal(leadPipelineStage("UNQUALIFIED"), "NEW");
  assert.equal(leadPipelineStage("CONVERTED"), "CONVERTED");
});
