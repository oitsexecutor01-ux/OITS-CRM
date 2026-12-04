import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { GET as listData, POST as createData } from "../src/app/api/data/route";
import { POST as toLead } from "../src/app/api/data/[id]/to-lead/route";
import { POST as toEnquiry } from "../src/app/api/leads/[id]/convert/route";
import { PATCH as updateEnquiry } from "../src/app/api/enquiries/[id]/route";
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
    { id: "manager", orgRole: "MANAGER", reportsToId: null },
    { id: "executive", orgRole: "EXECUTIVE", reportsToId: "manager" },
    { id: "peer", orgRole: "EXECUTIVE", reportsToId: "manager" },
    { id: "ae", orgRole: "ASSISTANT_EXECUTIVE", reportsToId: "executive" },
  ].map(user => ({ ...user, role: "SALES_STAFF" as const, name: user.id, email: `${user.id}@test.invalid`, isActive: true }));
  let actor = users[1];
  const companies: Row[] = [], records: Row[] = [], leads: Row[] = [], enquiries: Row[] = [], contacts: Row[] = [], clients: Row[] = [], activities: Row[] = [], handoffs: Row[] = [];
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement);
    t.after(() => { Reflect.set(target, key, original); });
  };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users);
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => unknown) => fn(prisma));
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
  assert.equal((await (await call(listData, "data")).json()).records.length, 1, "Manager sees their team's data");
  actor = users[1];
  assert.equal((await call(toLead, `data/${recordId}/to-lead`, {})).status, 200);
  assert.equal((await call(toLead, `data/${recordId}/to-lead`, {})).status, 200);
  assert.equal(leads.length, 1, "Repeated Go to Lead must not duplicate");
  assert.equal(leads[0].assignedStaffId, actor.id);
  assert.equal(leads[0].contactName, profile.contact.name);
  assert.equal(leads[0].email, profile.contact.email);
  assert.equal(contacts.length, 2, "Promotion reuses the selected scanned contact, even if another primary exists");
  const firstLead = leads[0];
  for (const status of ["PROPOSAL_SENT", "QUALIFIED", "QUOTATION"]) {
    response = await call(updateLead, `leads/${firstLead.id}`, { ...firstLead, status }, "PATCH");
    assert.equal(response.status, 200);
  }
  assert.equal(activities.filter(a => a.leadId === firstLead.id && a.type === "STAGE_CHANGE").length, 4);
  const proposal = { title: "Advertising Film Project", service: profile.service, requirement: profile.agreedScope, quotedAmount: 55000 };
  response = await call(toEnquiry, `leads/${firstLead.id}/convert`, proposal);
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  assert.equal(enquiries.length, 1); assert.equal(companies.length, 1);
  assert.equal(firstLead.status, "CONVERTED");
  assert.equal(enquiries[0].stage, "NEW");
  assert.equal(contacts.find(contact => contact.id === enquiries[0].contactId)?.name, profile.contact.name, "A shared phone cannot select another person");
  assert.deepEqual(enquiries[0].profile, records[0].payload);
  for (const stage of ["PROPOSAL_SENT", "QUALIFIED", "QUOTATION", "NEGOTIATION", "WON", "REPEAT", "REPEAT", "WON", "REPEAT"]) {
    response = await call(updateEnquiry, `enquiries/${enquiries[0].id}`, { stage }, "PATCH");
    assert.equal(response.status, 200, JSON.stringify(await response.json()));
  }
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
  response = await call(toClient, `enquiries/${next.id}/convert-client`, {});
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
});

test("visible pipeline order and legacy lead mappings retain old records", () => {
  assert.deepEqual(LEAD_PIPELINE.map(s => s.key), ["NEW", "PROPOSAL_SENT", "QUALIFIED", "QUOTATION"]);
  assert.deepEqual(ENQUIRY_STAGES.map(s => s.key), ["NEW", "PROPOSAL_SENT", "QUALIFIED", "QUOTATION", "NEGOTIATION", "WON", "REPEAT"]);
  assert.equal(leadPipelineStage("CONTACTED"), "PROPOSAL_SENT");
  assert.equal(leadPipelineStage("UNQUALIFIED"), "NEW");
  assert.equal(leadPipelineStage("CONVERTED"), "CONVERTED");
});
