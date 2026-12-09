import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertLinkedWork, assertScopedAssignment } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { companySchema, normalizeCompanyName } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("companies:read");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const scope = await crmReadScopes(user);
    const company = await prisma.company.findFirst({
      where: { id, AND: [scope.company] },
      include: {
        assignedStaff: { select: { id: true, name: true, email: true, role: true } },
        client: {
          where: scope.client,
          include: {
            convertedBy: { select: { id: true, name: true } },
          },
        },
        branches: { orderBy: { name: "asc" } },
        contacts: {
          include: { branch: true },
          orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
        },
        enquiries: {
          where: scope.enquiry,
          orderBy: { updatedAt: "desc" },
          include: {
            owner: { select: { id: true, name: true } },
            contact: { select: { id: true, name: true } },
          },
        },
        activities: {
          where: scope.activity,
          orderBy: { occurredAt: "desc" },
          include: {
            staff: { select: { id: true, name: true, role: true } },
            contact: { select: { id: true, name: true } },
            enquiry: { where: scope.enquiry, select: { id: true, title: true } },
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

async function PATCHHandler(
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
    const scope = await crmReadScopes(user);
    const where = { id, AND: [scope.company] };
    const existing = await prisma.company.findUniqueOrThrow({ where });
    await assertScopedAssignment(user, parsed.assignedStaffId, existing.assignedStaffId);
    const nameKey = normalizeCompanyName(parsed.name);
    const normalizedName = existing.normalizedName.startsWith("sheet-company-id:")
      ? existing.normalizedName
      : existing.sheetOwnerId ? `sheet:${existing.sheetOwnerId}:${nameKey}` : nameKey;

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
      where: { ...where, assignedStaffId: existing.assignedStaffId },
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
        client: { where: scope.client, select: { id: true, clientCode: true, status: true } },
      },
    });

    return NextResponse.json({ company });
  } catch (error) {
    return handleApiError(error);
  }
}

async function DELETEHandler(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireAuth("companies:delete");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    await assertLinkedWork(prisma, user, { companyId: id });
    await prisma.company.delete({ where: { id, AND: [(await crmReadScopes(user)).company] } });
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("companies", PATCHHandler);
export const DELETE = withRealtime("companies", DELETEHandler);
