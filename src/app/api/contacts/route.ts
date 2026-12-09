import { withRealtime } from "@/lib/realtime/publish";
import { resolveContactBranch } from "@/lib/company-branches";
import { companyReadScope } from "@/lib/org-access";
import { assertLinkedWork } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { contactSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("contacts:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim() || "";
    const companyId = searchParams.get("companyId")?.trim() || "";
    const preferredChannel = searchParams.get("preferredChannel")?.trim() || "";
    const consentStatus = searchParams.get("consentStatus")?.trim() || "";

    const where: Prisma.ContactWhereInput = { company: await companyReadScope(user) };
    if (companyId) where.companyId = companyId;
    if (preferredChannel) {
      where.preferredChannel = preferredChannel as Prisma.EnumPreferredChannelFilter;
    }
    if (consentStatus) {
      where.consentStatus = consentStatus as Prisma.EnumConsentStatusFilter;
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { jobTitle: { contains: search, mode: "insensitive" } },
        { branch: { name: { contains: search, mode: "insensitive" } } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { whatsappNumber: { contains: search, mode: "insensitive" } },
        { company: { name: { contains: search, mode: "insensitive" } } },
      ];
    }

    const contacts = await prisma.contact.findMany({
      where,
      orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
      include: {
        branch: true,
        company: { select: { id: true, name: true, city: true, assignedStaffId: true } },
        activities: {
          where: { type: "CALL" }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], take: 1,
          select: { id: true, occurredAt: true, outcome: true, summary: true, staff: { select: { id: true, name: true } } },
        },
      },
    });

    return NextResponse.json({ contacts: contacts.map(({ activities, ...contact }) => ({ ...contact, lastCall: activities[0] || null })) });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("contacts:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = contactSchema.parse(body);
    await assertLinkedWork(prisma, user, parsed);

    const contact = await prisma.$transaction(async (tx) => {
      const branchId = await resolveContactBranch(tx, parsed.companyId, parsed);
      if (parsed.isPrimary) {
        await tx.contact.updateMany({
          where: { companyId: parsed.companyId, isPrimary: true },
          data: { isPrimary: false },
        });
      }

      return tx.contact.create({
        data: {
          companyId: parsed.companyId,
          branchId,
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

    return NextResponse.json({ contact }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("contacts", POSTHandler);
