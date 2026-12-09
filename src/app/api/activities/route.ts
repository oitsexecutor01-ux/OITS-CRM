import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertLinkedWork } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { activitySchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("activities:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get("companyId")?.trim();
    const leadId = searchParams.get("leadId")?.trim();
    const enquiryId = searchParams.get("enquiryId")?.trim();
    const clientId = searchParams.get("clientId")?.trim();
    const type = searchParams.get("type")?.trim();

    const scope = await crmReadScopes(user);
    const where: Prisma.ActivityWhereInput = { AND: [scope.activity] };
    if (companyId) where.companyId = companyId;
    if (leadId) where.leadId = leadId;
    if (enquiryId) where.enquiryId = enquiryId;
    if (clientId) where.clientId = clientId;
    if (type) where.type = type as Prisma.EnumActivityTypeFilter;

    const activities = await prisma.activity.findMany({
      where,
      take: 100,
      orderBy: { occurredAt: "desc" },
      include: {
        staff: { select: { id: true, name: true, role: true } },
        company: { select: { id: true, name: true } },
        contact: { select: { id: true, name: true } },
        lead: { where: scope.lead, select: { id: true, companyName: true } },
        enquiry: { where: scope.enquiry, select: { id: true, title: true } },
        client: { where: scope.client, select: { id: true, clientCode: true } },
      },
    });

    return NextResponse.json({ activities });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("activities:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = activitySchema.parse(body);

    const occurredAt = parsed.occurredAt ? new Date(parsed.occurredAt) : new Date();

    const activity = await prisma.$transaction(async (tx) => {
      await assertLinkedWork(tx, user, parsed);
      const created = await tx.activity.create({
        data: {
          type: parsed.type,
          summary: parsed.summary,
          outcome: parsed.outcome || null,
          occurredAt,
          staffId: user.id,
          companyId: parsed.companyId || null,
          contactId: parsed.contactId || null,
          leadId: parsed.leadId || null,
          enquiryId: parsed.enquiryId || null,
          clientId: parsed.clientId || null,
        },
        include: {
          staff: { select: { id: true, name: true, role: true } },
          company: { select: { id: true, name: true } },
          contact: { select: { id: true, name: true } },
          enquiry: { select: { id: true, title: true } },
        },
      });

      if (parsed.leadId) {
        await tx.lead.update({
          where: { id: parsed.leadId },
          data: { lastOutreachAt: occurredAt },
        });
      }

      return created;
    });

    return NextResponse.json({ activity }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("activities", POSTHandler);
