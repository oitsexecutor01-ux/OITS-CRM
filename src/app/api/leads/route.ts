import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertScopedAssignment } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { leadSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  try {
    const { user, errorResponse } = await requireAuth("leads:read");
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "";
    const source = searchParams.get("source")?.trim() || "";
    const assignedStaffId = searchParams.get("assignedStaffId")?.trim() || "";

    const scope = await crmReadScopes(user);
    const where: Prisma.LeadWhereInput = { AND: [scope.lead] };
    if (status) where.status = status === "NEW" ? { in: ["NEW", "UNQUALIFIED"] } : status === "PROPOSAL_SENT" ? { in: ["PROPOSAL_SENT", "CONTACTED"] } : status as Prisma.EnumLeadStatusFilter;
    if (source) where.source = { equals: source, mode: "insensitive" };
    if (assignedStaffId) where.assignedStaffId = assignedStaffId;
    if (search) {
      where.OR = [
        { companyName: { contains: search, mode: "insensitive" } },
        { contactName: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { phone: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
      ];
    }

    const leads = await prisma.lead.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: {
        company: { where: scope.company, select: { address: true, city: true, state: true, postalCode: true, country: true, latitude: true, longitude: true } },
        assignedStaff: { select: { id: true, name: true, role: true } },
        convertedEnquiry: { where: scope.enquiry, select: { id: true, title: true, stage: true } },
        _count: { select: { activities: { where: scope.activity } } },
      },
    });

    return NextResponse.json({ leads });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = leadSchema.parse(body);
    await assertScopedAssignment(user, parsed.assignedStaffId || user.id);
    if (parsed.status === "CONVERTED") {
      return NextResponse.json({ error: "Create the lead first, then use Convert to Enquiry." }, { status: 400 });
    }

    const lead = await prisma.lead.create({
      data: {
        companyName: parsed.companyName,
        contactName: parsed.contactName,
        jobTitle: parsed.jobTitle || null,
        email: parsed.email || null,
        phone: parsed.phone || null,
        whatsappNumber: parsed.whatsappNumber || null,
        city: parsed.location?.city || parsed.city || null,
        industry: parsed.industry || null,
        source: parsed.source,
        ...(parsed.service !== undefined || parsed.location ? { profile: {
          ...(parsed.service !== undefined ? { service: parsed.service } : {}),
          ...(parsed.location ? { location: parsed.location } : {}),
        } } : {}),
        status: parsed.status ?? "NEW",
        notes: parsed.notes || null,
        assignedStaffId: parsed.assignedStaffId || user.id,
      },
      include: {
        assignedStaff: { select: { id: true, name: true, role: true } },
        _count: { select: { activities: true } },
      },
    });

    return NextResponse.json({ lead }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("leads", POSTHandler);
