import { withRealtime } from "@/lib/realtime/publish";
import { resolveContactBranch } from "@/lib/company-branches";
import { companyReadScope } from "@/lib/org-access";
import { assertLinkedWork } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { contactSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

async function PATCHHandler(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("contacts:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = contactSchema.parse(body);

    await assertLinkedWork(prisma, user, { contactId: id });
    await assertLinkedWork(prisma, user, { companyId: parsed.companyId });

    const company = await companyReadScope(user);
    const contact = await prisma.$transaction(async (tx) => {
      const branchId = await resolveContactBranch(tx, parsed.companyId, parsed);
      if (parsed.isPrimary) {
        await tx.contact.updateMany({
          where: { companyId: parsed.companyId, isPrimary: true, id: { not: id } },
          data: { isPrimary: false },
        });
      }

      const existing = await tx.contact.findUniqueOrThrow({ where: { id } });
      return tx.contact.update({
        where: { id, company },
        data: {
          companyId: parsed.companyId,
          branchId: branchId === undefined && existing.companyId !== parsed.companyId ? null : branchId,
          name: parsed.name,
          jobTitle: parsed.jobTitle || null,
          phone: parsed.phone || null,
          whatsappNumber: parsed.whatsappNumber || null,
          email: parsed.email || null,
          preferredChannel: parsed.preferredChannel,
          consentStatus: parsed.consentStatus,
          isPrimary: parsed.isPrimary ?? false,
        },
        include: {
          company: { select: { id: true, name: true } },
        },
      });
    });

    return NextResponse.json({ contact });
  } catch (error) {
    return handleApiError(error);
  }
}

async function DELETEHandler(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("contacts:delete");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    await assertLinkedWork(prisma, user, { contactId: id });
    await prisma.contact.delete({ where: { id, company: await companyReadScope(user) } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("contacts", PATCHHandler);
export const DELETE = withRealtime("contacts", DELETEHandler);
