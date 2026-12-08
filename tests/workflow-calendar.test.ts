import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { OrgRole } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { SESSION_COOKIE_NAME, signSessionToken } from "../src/lib/auth";
import { POST as schedule } from "../src/app/api/workflow/work/route";
import { PATCH as manage } from "../src/app/api/workflow/work/[kind]/[id]/route";
import { GET as followUpList } from "../src/app/api/follow-ups/route";
import { GET as calendar } from "../src/app/api/dashboard/calendar/route";
import { moveWorkflowWork } from "../src/lib/workflow-work";
import { WORKFLOW_STEPS, followUpSourceLabel, type WorkflowStep } from "../src/lib/workflow-calendar";

const require = createRequire(import.meta.url);
const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
// Heterogeneous in-memory Prisma rows include hydrated relation fixtures.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;
function matches(row: Row, where: Row): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value === undefined) return true;
    if (key === "AND") return value.every((part: Row) => matches(row, part));
    if (key === "OR") return value.some((part: Row) => matches(row, part));
    if (value instanceof Date) return +row[key] === +value;
    if (value === null || typeof value !== "object") return row[key] === value;
    if ("in" in value) return value.in.includes(row[key]);
    if ("gte" in value || "lt" in value) return (!value.gte || row[key] >= value.gte) && (!value.lt || row[key] < value.lt);
    return !!row[key] && matches(row[key], value);
  });
}
const person = (id: string, orgRole: OrgRole, reportsToId: string | null) => ({ id, name: id, email: `${id}@example.invalid`, role: "SALES_STAFF" as const, orgRole, reportsToId, isActive: true, archivedAt: null });

test("four step calendars isolate records and teams; upper levels schedule, reassign, reschedule and complete with reminder ownership", async t => {
  const users = [person("founder", "FOUNDER", null), person("executive1", "EXECUTIVE", "founder"), person("executive2", "EXECUTIVE", "founder"),
    person("ae1", "ASSISTANT_EXECUTIVE", "executive2"), person("ae2", "ASSISTANT_EXECUTIVE", "executive2"), person("outside", "ASSISTANT_EXECUTIVE", "executive1"),
    { ...person("inactive", "ASSISTANT_EXECUTIVE", "executive2"), isActive: false }];
  let actor = users[2];
  const company = { id: "company", name: "Client Company", sheetOwnerId: "ae1", assignedStaffId: "ae1" };
  const contacts = [{ id: "contact", name: "Contact A", companyId: company.id }];
  const sources = {
    dataRecord: [{ id: "DATA", ownerId: "ae1", companyId: company.id, company, leadId: null }],
    lead: [{ id: "LEADS", assignedStaffId: "ae1", companyId: company.id, companyName: company.name, company, convertedEnquiryId: null, status: "NEW" }],
    enquiry: [{ id: "ENQUIRY", ownerId: "ae1", companyId: company.id, company, client: null, contactId: "contact", stage: "NEW" }],
    client: [{ id: "CLIENTS", convertedById: "ae1", companyId: company.id, company, sourceEnquiryId: null, primaryContactId: "contact" }],
  };
  const work: Record<"followUp" | "appointment", Row[]> = { followUp: [], appointment: [] };
  const reminders: Row[] = [];
  const logs: Row[] = [];
  let clock = Date.parse("2026-12-04T10:00:00Z");
  const stub = (target: object, key: string, replacement: unknown) => {
    const original = Reflect.get(target, key); Reflect.set(target, key, replacement); t.after(() => { Reflect.set(target, key, original); });
  };
  stub(prisma.user, "findUnique", async () => actor);
  stub(prisma.user, "findMany", async () => users.map(user => ({ ...user, department: "MARKETING" })));
  const systemMessages: { id: string; channel: string; body: string }[] = [];
  stub(prisma.company, "findUnique", async () => company);
  stub(prisma.chatMessage, "createMany", async ({ data }: { data: typeof systemMessages }) => { systemMessages.push(...data); return { count: data.length }; });
  stub(prisma.contact, "findMany", async () => contacts);
  stub(prisma, "$transaction", async (fn: (tx: typeof prisma) => unknown) => fn(prisma));
  for (const [model, rows] of Object.entries(sources)) stub(Reflect.get(prisma, model), "findFirst", async ({ where }: Row) => rows.find(row => matches(row, where)) || null);
  const hydrate = (row: Row) => ({ ...row, company, contact: contacts.find(contact => contact.id === row.contactId),
    assignedTo: users.find(user => user.id === row.assignedToId), assignedStaff: users.find(user => user.id === row.assignedStaffId), createdBy: users.find(user => user.id === row.createdById) });
  for (const model of ["followUp"] as const) {
    stub(prisma[model], "create", async ({ data }: Row) => {
      const row = { id: `${model}-${work[model].length}`, updatedAt: new Date(++clock), status: model === "followUp" ? "PENDING" : "SCHEDULED", ...data };
      work[model].push(row); return row;
    });
    stub(prisma[model], "findFirst", async ({ where }: Row) => work[model].find(row => matches(hydrate(row), where)) || null);
    stub(prisma[model], "findMany", async ({ where }: Row) => work[model].filter(row => matches(hydrate(row), where)).map(hydrate));
    stub(prisma[model], "updateMany", async ({ where, data }: Row) => {
      let count = 0; for (const row of work[model]) if (matches(row, where)) { Object.assign(row, data, { updatedAt: new Date(++clock) }); count++; } return { count };
    });
  }
  stub(prisma.reminder, "create", async ({ data }: Row) => { reminders.push(data); return data; });
  stub(prisma.reminder, "updateMany", async ({ where, data }: Row) => { let count = 0; for (const row of reminders) if (matches(row, where)) { Object.assign(row, data); count++; } return { count }; });
  stub(prisma.activity, "create", async ({ data }: Row) => { logs.push(data); return data; });
  async function call(handler: () => Promise<Response>) {
    const token = await signSessionToken({ ...actor, sub: actor.id });
    return workAsyncStorage.run({ route: "/api/workflow" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, handler));
  }
  async function create(step: WorkflowStep, kind: "followUp" | "appointment", extra: Row = {}) {
    return call(() => schedule(new Request("http://localhost/api/workflow/work", { method: "POST", body: JSON.stringify({ step, recordId: step, kind, title: `${step} work`, startsAt: "2026-12-05T10:00", endsAt: "2026-12-05T11:00", assignedToId: "ae1", contactId: "contact", ...extra }) })));
  }
  async function update(kind: "followUp" | "appointment", row: Row, extra: Row) {
    return call(() => manage(new Request("http://localhost/api/workflow/work", { method: "PATCH", body: JSON.stringify({ version: row.updatedAt.toISOString(), ...extra }) }), { params: Promise.resolve({ kind, id: row.id }) }));
  }
  async function list(step: WorkflowStep) {
    const response = await call(() => calendar(new Request(`http://localhost/api/dashboard/calendar?month=2026-12&step=${step}`)));
    assert.equal(response.status, 200); return (await response.json()).events as Row[];
  }
  for (const step of WORKFLOW_STEPS) for (const type of ["CASUAL", "ZOOM"] as const) {
    assert.equal((await create(step, "followUp", { type })).status, 201);
    assert.equal(work.followUp.at(-1)?.workflowOriginStep, step);
    assert.equal(work.followUp.at(-1)?.contactId, "contact");
  }
  for (const step of WORKFLOW_STEPS) {
    const events = await list(step); assert.equal(events.length, 2); assert(events.every(row => row.workflowStep === step));
    assert(events.every(row => row.canManage && row.contactName === "Contact A"));
    assert(events.every(row => row.reassignMembers.map((member: Row) => member.id).join() === "executive1,ae2"));
  }
  assert.equal((await create("DATA", "followUp", { contactId: "foreign-contact" })).status, 400);
  assert.equal((await create("DATA", "followUp", { assignedToId: "outside" })).status, 403);
  const first = work.followUp[0];
  for (const target of ["outside", "founder", "inactive"]) assert.equal((await update("followUp", first, { action: "REASSIGN", assignedToId: target })).status, 403);
  actor = users[1];
  for (const step of WORKFLOW_STEPS) { assert.equal((await list(step)).length, 0); assert.equal((await create(step, "followUp")).status, 404); }
  assert.equal((await update("followUp", first, { action: "COMPLETE" })).status, 404);
  actor = users[4]; assert.equal((await update("followUp", first, { action: "REASSIGN", assignedToId: "ae2" })).status, 404);
  actor = users[2];
  const oldVersion = first.updatedAt.toISOString();
  // A creator's previous access must disappear when assigned to a peer.
  first.createdById = "ae1";
  assert.equal((await update("followUp", first, { action: "REASSIGN", assignedToId: "ae2" })).status, 200);
  assert.equal(first.assignedToId, "ae2"); assert.equal(reminders[0].userId, "ae2");
  assert.equal(systemMessages.length, 1, "Calendar/Reassign action also posts exactly one system notice");
  assert.equal(systemMessages[0].channel, "department:MARKETING");
  assert.equal((await update("followUp", first, { action: "COMPLETE", version: oldVersion })).status, 409);
  actor = users[3]; assert.equal((await list("DATA")).length, 1);
  assert.equal((await update("followUp", first, { action: "COMPLETE" })).status, 404);
  actor = users[4]; assert.equal((await list("DATA")).length, 1);
  assert.equal((await update("followUp", first, { action: "RESCHEDULE", startsAt: "2026-12-06T12:00" })).status, 200);
  assert.equal(reminders[0].remindAt.toISOString(), "2026-12-06T06:25:00.000Z");
  assert.equal(first.endsAt.toISOString(), "2026-12-06T07:30:00.000Z", "Rescheduling preserves the original one-hour duration");
  actor = users[0]; assert.equal((await update("followUp", first, { action: "COMPLETE" })).status, 200);
  assert.equal(reminders[0].status, "COMPLETED"); assert(logs.length >= 3);
  actor = users[2];
  const appointment = work.followUp[1];
  assert.equal((await update("followUp", appointment, { action: "REASSIGN", assignedToId: "ae2" })).status, 200);
  assert.equal(reminders.find(row => row.followUpId === appointment.id)?.userId, "ae2");
  // Only pending items move. Completed history stays in its originating step.
  await moveWorkflowWork(prisma, "DATA", "DATA", "LEADS", "LEADS", company.id);
  await moveWorkflowWork(prisma, "DATA", "DATA", "LEADS", "LEADS", company.id);
  assert.equal(first.workflowStep, "DATA"); assert.equal(appointment.workflowStep, "LEADS"); assert.equal(appointment.workflowOriginStep, "DATA");
  await moveWorkflowWork(prisma, "LEADS", "LEADS", "ENQUIRY", "ENQUIRY", company.id);
  assert.equal(appointment.enquiryId, "ENQUIRY");
  await moveWorkflowWork(prisma, "ENQUIRY", "ENQUIRY", "CLIENTS", "CLIENTS", company.id);
  assert.equal(appointment.workflowStep, "CLIENTS");
  await moveWorkflowWork(prisma, "CLIENTS", "CLIENTS", "LEADS", "repeat", company.id);
  assert.equal(appointment.workflowRecordId, "repeat"); assert.equal(work.followUp.length, 8);
  for (const type of ["CASUAL", "IN_PERSON", "CALL", "WHATSAPP", "EMAIL", "PAYMENT", "ZOOM", "VR"]) {
    const response = await create("DATA", "followUp", { type, purpose: "OTHER", purposeOther: "Customer request" });
    assert.equal(response.status, 201, `${type} can be scheduled from Data`);
    assert.equal(work.followUp.at(-1)?.type, type, "Selected type reaches the unified follow-up database write");
  }

  assert.equal((await create("DATA", "appointment")).status, 400, "Separate appointment scheduling is removed");
  assert.equal((await create("DATA", "followUp", { purpose: "OTHER", purposeOther: "  " })).status, 400);
  assert.equal(work.appointment.length, 0);

  // Campaign calendars include only their saved audience, retain promoted work,
  // and intersect campaign/data access with the assignee's reporting scope.
  stub(prisma.campaign, "findFirst", async ({ where }: Row) => {
    const campaign = { id: "campaign", ownerId: "ae1" };
    return matches(campaign, where) ? campaign : null;
  });
  let emptyAudience = false;
  stub(prisma.dataRecord, "findMany", async ({ where }: Row) => {
    assert.equal(where.campaigns.some.campaignId, "campaign");
    assert(where.company, "Audience must apply company visibility");
    return emptyAudience ? [] : [{ id: "DATA", leadId: "LEADS" }];
  });
  stub(prisma.staffTask, "findMany", async () => { assert.fail("Campaign calendars must not fetch unrelated staff tasks"); });
  const campaignCalendar = (id = "campaign") => call(() => calendar(new Request(`http://localhost/api/dashboard/calendar?month=2026-12&campaignId=${id}`)));
  actor = users[2];
  const campaignResult = await campaignCalendar();
  assert.equal(campaignResult.status, 200);
  const campaignEvents = (await campaignResult.json()).events as Row[];
  assert(campaignEvents.some(event => event.id === appointment.id), "Promoted follow-ups remain visible through their Data origin");
  assert(campaignEvents.some(event => event.workflowOriginStep === "LEADS"), "Schedule actions on promoted campaign leads also appear");
  assert(campaignEvents.every(event => ["DATA", "LEADS"].includes(event.workflowOriginStep)));
  actor = users[3];
  const ownCampaignEvents = (await (await campaignCalendar()).json()).events as Row[];
  assert(!ownCampaignEvents.some(event => event.id === first.id || event.id === appointment.id), "Reassigned work outside the viewer's branch stays hidden");
  actor = users[1];
  assert.equal((await campaignCalendar()).status, 404, "An unrelated executive cannot read the campaign calendar");
  actor = users[2];
  assert.equal((await campaignCalendar("missing")).status, 404);
  emptyAudience = true;
  assert.deepEqual((await (await campaignCalendar()).json()).events, [], "An empty campaign must not show global events");

  emptyAudience = false;
  let campaignMemberAvailable = true;
  stub(prisma.dataRecord, "findFirst", async ({ where }: Row) => {
    const { campaigns, ...scope } = where;
    if (campaigns && (!campaignMemberAvailable || campaigns.some.campaignId !== "campaign")) return null;
    return sources.dataRecord.find(row => matches(row, scope)) || null;
  });
  assert.equal((await create("DATA", "followUp", { campaignId: "missing" })).status, 404);
  campaignMemberAvailable = false;
  assert.equal((await create("DATA", "followUp", { campaignId: "campaign" })).status, 404, "A readable record must also belong to this campaign");
  campaignMemberAvailable = true;
  assert.equal((await create("ENQUIRY", "followUp", { campaignId: "campaign" })).status, 400);
  actor = users[1];
  assert.equal((await create("DATA", "followUp", { campaignId: "campaign" })).status, 404, "Peers cannot inject campaign provenance");
  actor = users[2];
  assert.equal((await create("DATA", "followUp", { campaignId: "campaign" })).status, 201);
  const campaignWork = work.followUp.at(-1)!;
  assert.equal(campaignWork.workflowStep, "DATA", "Scheduling still uses the underlying record's work permissions");
  assert.equal(campaignWork.workflowOriginStep, "CAMPAIGNS");
  assert.equal(campaignWork.workflowOriginRecordId, "campaign");
  assert.equal(followUpSourceLabel(campaignWork), "Step 2: Campaigns");
  assert.equal(followUpSourceLabel({ workflowOriginStep: "DATA", workflowStep: "LEADS" }), "Step 1: Data");
  assert.equal(followUpSourceLabel({ workflowStep: "LEADS" }), "Step 3: Leads");
  assert.equal(followUpSourceLabel({}), "General follow-up");
  await moveWorkflowWork(prisma, "DATA", "DATA", "CLIENTS", "client", company.id);
  assert.equal(campaignWork.workflowOriginStep, "CAMPAIGNS", "Promotions preserve original campaign provenance");
  assert((await (await campaignCalendar()).json()).events.some((event: Row) => event.id === campaignWork.id), "Campaign calendar retains promoted campaign-created work");
  stub(prisma.campaign, "findMany", async ({ where }: Row) => {
    const campaign = { id: "campaign", name: "December outreach", ownerId: "ae1" };
    return matches(campaign, where) ? [campaign] : [];
  });
  const listing = await call(() => followUpList(new Request("http://localhost/api/follow-ups?view=ALL&step=CAMPAIGNS")));
  assert.equal(listing.status, 200);
  const campaignRows = (await listing.json()).followUps;
  assert.equal(campaignRows.length, 1);
  assert.equal(campaignRows[0].sourceCampaign.name, "December outreach");
  assert.equal(campaignRows[0].workflowOriginStep, "CAMPAIGNS");
  const notificationsBefore = systemMessages.length;
  actor = users[2];
  assert.equal((await update("followUp", campaignWork, { action: "REASSIGN", assignedToId: "executive1" })).status, 200, "An authorized Executive can hand a follow-up to a same-department peer");
  assert.equal(campaignWork.assignedToId, "executive1");
  assert.equal(reminders.find(row => row.followUpId === campaignWork.id)?.userId, "executive1");
  assert.equal(systemMessages.length, notificationsBefore + 1);
  assert(!(await list("CLIENTS")).some(event => event.id === campaignWork.id), "A same-level transfer does not grant the previous Executive access to the peer's work");
  actor = users[1];
  assert((await list("CLIENTS")).some(event => event.id === campaignWork.id), "The receiving peer sees the follow-up in their calendar");




});
