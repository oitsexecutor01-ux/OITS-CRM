import { withRealtime } from "@/lib/realtime/publish";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { crmReadScopes } from "@/lib/org-access";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { dataRecordEditSchema, dataRecordStatusSchema, dataRecordRemarkSchema, dataRecordCallSchema } from "@/lib/data-record-edit";
import { normalizeCompanyName, normalizePhone } from "@/lib/validators";
import { primaryProfileContact, saveProfileContacts, profileContacts } from "@/lib/profile-contact";

type Context = { params: Promise<{ id: string }> };

async function PATCHHandler(request: Request, { params }: Context) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await params;
    const input = z.union([dataRecordStatusSchema, dataRecordRemarkSchema, dataRecordCallSchema, dataRecordEditSchema]).parse(await request.json());
    const record = await prisma.$transaction(async tx => {
      const scope = await crmReadScopes(user, tx);
      const existing = await tx.dataRecord.findFirst({ where: { id, ownerId: scope.ownerIds, company: scope.sheetCompany }, include: { company: true } });
      if (!existing) throw new ApiError("Data record not found.", 404);
      const previous = existing.payload && typeof existing.payload === "object" && !Array.isArray(existing.payload) ? existing.payload : {};
      if ("action" in input) {
        const people = profileContacts(previous);
        const person = people.find(contact => [contact.phone || contact.whatsappNumber, ...(contact.extraPhones ?? [])].some(phone => normalizePhone(phone) === input.phone));
        if (!person) throw new ApiError("This phone number is no longer saved on this Data record. Refresh and try again.");
        const occurredAt = new Date();
        const activity = await tx.activity.create({ data: {
          type: "CALL", companyId: existing.companyId, staffId: user.id, occurredAt,
          summary: `Dialer requested for ${person.name || existing.company.name} (+${input.phone}). Call result pending.`,
        } });
        const lastCall = { activityId: activity.id, occurredAt: occurredAt.toISOString(), phone: input.phone, contactName: person.name, staffId: user.id, staffName: user.name };
        return tx.dataRecord.update({ where: { id }, data: {
          payload: { ...previous, lastCall } as Prisma.InputJsonObject,
        } });
      }
      if ("status" in input) {
        return tx.dataRecord.update({ where: { id }, data: {
          payload: { ...previous, status: input.status } as Prisma.InputJsonObject,
        } });
      }
      if ("remark" in input) {
        return tx.dataRecord.update({ where: { id }, data: {
          payload: { ...previous, remark: input.remark } as Prisma.InputJsonObject,
        } });
      }
      const companyKey = normalizeCompanyName(input.companyName);
      await tx.company.update({ where: { id: existing.companyId }, data: {
        name: input.companyName,
        normalizedName: existing.company.normalizedName.startsWith("sheet:") ? `sheet:${existing.company.sheetOwnerId || existing.ownerId}:${companyKey}` : companyKey,
        industry: input.industry, city: input.city, website: input.website,
      } });
      await saveProfileContacts(tx, existing.companyId, input);
      return tx.dataRecord.update({ where: { id }, data: {
        payload: { ...previous, ...input, companyId: existing.companyId, primaryContactIndex: input.contacts.length ? input.primaryContactIndex ?? 0 : undefined, contact: primaryProfileContact(input) } as Prisma.InputJsonObject,
      } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 30000 });
    return NextResponse.json({ record });
  } catch (error) { return handleApiError(error); }
}

async function DELETEHandler(request: Request, { params }: Context) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await params;
    z.object({ confirm: z.literal(true) }).strict().parse(await request.json());
    const scope = await crmReadScopes(user);
    const deleted = await prisma.dataRecord.deleteMany({ where: { id, ownerId: scope.ownerIds, company: scope.sheetCompany } });
    if (!deleted.count) throw new ApiError("Data record not found.", 404);
    return NextResponse.json({ deleted: true });
  } catch (error) { return handleApiError(error); }
}

export const PATCH = withRealtime("data", PATCHHandler);
export const DELETE = withRealtime("data", DELETEHandler);
