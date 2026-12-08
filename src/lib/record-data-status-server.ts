import { prisma } from "./prisma";
import { crmReadScopes } from "./org-access";
import type { OrgAccount } from "./organization";
import { readDataTemperature, statusReferenceKey, type StatusReference, type RecordStatus } from "./record-data-status";

// Resolve the original Data record, including repeated opportunities. A company's
// other Data entries must never supply the status for an unrelated record.
export async function recordDataStatuses(user: OrgAccount, references: StatusReference[]) {
  const scope = await crmReadScopes(user);
  const values = new Map<string, RecordStatus>();
  const links = new Map<string, string>();
  const seen = new Set<string>();
  let pending = references;
  for (let depth = 0; pending.length && depth < 50; depth++) {
    const unique = [...new Map(pending.map(ref => [statusReferenceKey(ref), ref])).values()].filter(ref => !seen.has(statusReferenceKey(ref)));
    unique.forEach(ref => seen.add(statusReferenceKey(ref)));
    const ids = (step: StatusReference["step"]) => unique.filter(ref => ref.step === step).map(ref => ref.id);
    const [data, leads, enquiries, clients] = await Promise.all([
      ids("DATA").length ? prisma.dataRecord.findMany({ where: { id: { in: ids("DATA") }, ownerId: scope.ownerIds, company: scope.sheetCompany }, select: { id: true, payload: true } }) : [],
      ids("LEADS").length ? prisma.lead.findMany({ where: { id: { in: ids("LEADS") }, AND: [scope.lead] }, select: { id: true, repeatFromId: true, sourceData: { where: { ownerId: scope.ownerIds, company: scope.sheetCompany }, select: { id: true, payload: true } } } }) : [],
      ids("ENQUIRY").length ? prisma.enquiry.findMany({ where: { id: { in: ids("ENQUIRY") }, AND: [scope.enquiry] }, select: { id: true, sourceLead: { where: scope.lead, select: { id: true } } } }) : [],
      ids("CLIENTS").length ? prisma.client.findMany({ where: { id: { in: ids("CLIENTS") }, AND: [scope.client] }, select: { id: true, sourceEnquiryId: true } }) : [],
    ]);
    pending = [];
    const link = (from: StatusReference, to: StatusReference) => { links.set(statusReferenceKey(from), statusReferenceKey(to)); pending.push(to); };
    for (const row of data) values.set(`DATA:${row.id}`, { dataRecordId: row.id, status: readDataTemperature(row.payload) });
    for (const row of leads) {
      if (row.sourceData) values.set(`LEADS:${row.id}`, { dataRecordId: row.sourceData.id, status: readDataTemperature(row.sourceData.payload) });
      else if (row.repeatFromId) link({ step: "LEADS", id: row.id }, { step: "ENQUIRY", id: row.repeatFromId });
    }
    for (const row of enquiries) if (row.sourceLead) link({ step: "ENQUIRY", id: row.id }, { step: "LEADS", id: row.sourceLead.id });
    for (const row of clients) if (row.sourceEnquiryId) link({ step: "CLIENTS", id: row.id }, { step: "ENQUIRY", id: row.sourceEnquiryId });
  }
  return Object.fromEntries(references.map(ref => {
    const initial = statusReferenceKey(ref);
    const visited = new Set<string>();
    let key = initial;
    while (!values.has(key) && links.has(key) && !visited.has(key)) { visited.add(key); key = links.get(key)!; }
    return [initial, values.get(key) ?? null];
  }));
}
