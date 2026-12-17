import { z } from "zod";
import { ApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { hasUserPermission } from "@/lib/rbac";
import { normalizeCompanyName } from "@/lib/validators";
import { audit, getConversation, inboxRoute, inboxTransaction, notifyInbox, type InboxParams } from "@/lib/whatsapp/context";
import { inboxRecords } from "@/lib/whatsapp/records";

const recordType = z.enum(["DATA_RECORD", "ENQUIRY", "CLIENT", "COMPANY", "CONTACT"]);
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("LINK"), type: recordType, recordId: z.string().min(1).max(128) }),
  z.object({ action: z.literal("CREATE_ENQUIRY"), companyName: z.string().trim().min(2).max(160),
    contactName: z.string().trim().min(1).max(120), title: z.string().trim().min(1).max(160),
    service: z.string().trim().min(1).max(120), requirement: z.string().trim().min(1).max(4000) }),
]);

export const GET = inboxRoute(async (user, request, context: InboxParams) => {
  const { id } = await context.params;
  await getConversation(prisma, user.organizationId, id);
  const { type, search } = z.object({ type: recordType, search: z.string().trim().max(120).optional() })
    .parse(Object.fromEntries(new URL(request.url).searchParams));
  const records = await inboxRecords(prisma, user, type, { search });
  return Response.json({ records: records.map(record => ({ id: record.id, label: record.label })) });
});

export const POST = inboxRoute(async (user, request, context: InboxParams) => {
  const { id } = await context.params;
  const { organizationId } = user;
  const parsed = input.parse(await request.json());
  const linkedRecord = await inboxTransaction(organizationId, async tx => {
    const row = await getConversation(tx, organizationId, id);
    let linked: Awaited<ReturnType<typeof inboxRecords>>[number];
    if (parsed.action === "LINK") {
      linked = (await inboxRecords(tx, user, parsed.type, { id: parsed.recordId }))[0];
      if (!linked) throw new ApiError("CRM record not found or unavailable to your account.", 404);
    } else {
      if (!(["companies:write", "contacts:write", "enquiries:write"] as const).every(permission => hasUserPermission(user, permission))) {
        throw new ApiError("Company, contact and enquiry write access is required.", 403);
      }
      const normalizedName = normalizeCompanyName(parsed.companyName);
      if (!normalizedName) throw new ApiError("Enter a valid company name.", 422);
      if (await tx.company.findFirst({ where: { organizationId, normalizedName }, select: { id: true } })) {
        throw new ApiError("This company name already exists. Use Link Existing or enter the new company's name.", 409);
      }
      const company = await tx.company.create({ data: {
        organizationId, name: parsed.companyName, normalizedName, assignedStaffId: user.id, source: "WhatsApp",
      } });
      const contact = await tx.contact.create({ data: {
        organizationId, companyId: company.id, name: parsed.contactName, phone: `+${row.phone}`,
        whatsappNumber: `+${row.phone}`, preferredChannel: "WHATSAPP", isPrimary: true,
        consentStatus: row.optedOut ? "OPTED_OUT" : row.optInAt ? "OPTED_IN" : "PENDING",
      } });
      const enquiry = await tx.enquiry.create({ data: { organizationId, companyId: company.id, contactId: contact.id,
        ownerId: user.id, title: parsed.title, service: parsed.service, requirement: parsed.requirement } });
      linked = { id: enquiry.id, label: enquiry.title, companyId: company.id, contactId: contact.id, enquiryId: enquiry.id, href: `/enquiries/${enquiry.id}` };
    }
    const linkedRecordType = parsed.action === "LINK" ? parsed.type : "ENQUIRY";
    const references = {
      companyId: linked.companyId, contactId: linked.contactId ?? null,
      enquiryId: linked.enquiryId ?? null, clientId: linked.clientId ?? null,
      dataRecordId: linked.dataRecordId ?? null,
    };
    await tx.whatsAppConversation.update({ where: { id, organizationId }, data: {
      linkedRecordType, linkedRecordId: linked.id, ...references,
    } });
    await audit(tx, organizationId, parsed.action === "LINK" ? "RECORD_LINKED" : "ENQUIRY_CREATED",
      { linkedRecordType, linkedRecordId: linked.id, previousRecordId: row.linkedRecordId }, id, user.id);
    return { id: linked.id, label: linked.label, href: linked.href, type: linkedRecordType };
  });
  await notifyInbox(user.organizationId);
  return Response.json({ linkedRecord }, { status: parsed.action === "LINK" ? 200 : 201 });
});
