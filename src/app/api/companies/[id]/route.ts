import { assertLinkedWork, assertAssignment } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { companySchema, normalizeCompanyName } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireAuth("companies:read");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const company = await prisma.company.findUnique({
      where: { id },
      include: {
        assignedStaff: { select: { id: true, name: true, email: true, role: true } },
        client: {
          include: {
            convertedBy: { select: { id: true, name: true } },
          },
        },
        contacts: {
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        },
        enquiries: {
          orderBy: { updatedAt: "desc" },
          include: {
            owner: { select: { id: true, name: true } },
            contact: { select: { id: true, name: true } },
          },
        },
        activities: {
          orderBy: { occurredAt: "desc" },
          include: {
            staff: { select: { id: true, name: true, role: true } },
            contact: { select: { id: true, name: true } },
            enquiry: { select: { id: true, title: true } },
          },
        },
      },
    });

    if (!company) {
      return NextResponse.json({ error: "Company not found." }, { status: 404 });
    }

    return NextResponse.json({ company });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("companies:write");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = companySchema.parse(body);
    await assertLinkedWork(prisma, user, { companyId: id });
    const existing = await prisma.company.findUniqueOrThrow({ where: { id } });
    assertAssignment(user, parsed.assignedStaffId, existing.assignedStaffId);
    const normalizedName = normalizeCompanyName(parsed.name);

    const duplicate = await prisma.company.findFirst({
      where: {
        normalizedName,
        id: { not: id },
      },
    });

    if (duplicate) {
      return NextResponse.json(
        { error: `Another company named "${duplicate.name}" already exists.` },
        { status: 409 }
      );
    }

    const company = await prisma.company.update({
      where: { id },
      data: {
        name: parsed.name,
        normalizedName,
        industry: parsed.industry || null,
        city: parsed.city || null,
        website: parsed.website || null,
        source: parsed.source || null,
        assignedStaffId: parsed.assignedStaffId === undefined ? existing.assignedStaffId : parsed.assignedStaffId || null,
        tags: parsed.tags ?? [],
      },
      include: {
        assignedStaff: { select: { id: true, name: true, role: true } },
        client: { select: { id: true, clientCode: true, status: true } },
      },
    });

    return NextResponse.json({ company });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireAuth("companies:delete");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    await prisma.company.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}
