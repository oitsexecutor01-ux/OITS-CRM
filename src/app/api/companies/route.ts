import { deleteCompanies } from "@/lib/delete-companies";
import { withRealtime } from "@/lib/realtime/publish";
import { crmReadScopes } from "@/lib/org-access";
import { assertScopedAssignment } from "@/lib/work-access";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { companySchema, normalizeCompanyName } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("companies:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim() || "";
    const industry = searchParams.get("industry")?.trim() || "";
    const source = searchParams.get("source")?.trim() || "";
    const assignedStaffId = searchParams.get("assignedStaffId")?.trim() || "";
    const clientOnly = searchParams.get("clientOnly");

    const scope = await crmReadScopes(user);
    const filters: Prisma.CompanyWhereInput[] = [scope.company];
    if (searchParams.get("view") === "client-360") {
      filters.push({ OR: [{ client360Visible: true }, { client: { is: scope.client } }] });
    }
    const where: Prisma.CompanyWhereInput = { AND: filters };

    // Keep linked companies available to contacts, follow-ups and other module pickers.
    if (searchParams.get("directory") === "true") where.directoryRemovedAt = null;

    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { city: { contains: search, mode: "insensitive" } },
        { industry: { contains: search, mode: "insensitive" } },
        { website: { contains: search, mode: "insensitive" } },
        { tags: { has: search } },
      ];
    }

    if (industry) where.industry = { equals: industry, mode: "insensitive" };
    if (source) where.source = { equals: source, mode: "insensitive" };
    if (assignedStaffId) where.assignedStaffId = assignedStaffId;
    if (clientOnly === "true") where.client = { is: scope.client };
    if (clientOnly === "false") filters.push({ NOT: { client: { is: scope.client } } });

    const companies = await prisma.company.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      include: {
        assignedStaff: { select: { id: true, name: true, role: true } },
        client: { where: scope.client, select: { id: true, clientCode: true, status: true } },
        _count: {
          select: {
            contacts: true,
            enquiries: { where: scope.enquiry },
            activities: { where: scope.activity },
          },
        },
      },
    });

    return NextResponse.json({ companies });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("companies:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = companySchema.parse(body);
    await assertScopedAssignment(user, parsed.assignedStaffId || user.id);
    const normalizedName = normalizeCompanyName(parsed.name);

    const scope = await crmReadScopes(user);
    const existing = await prisma.company.findFirst({
      where: { normalizedName },
    });

    if (existing) {
      const visible = await prisma.company.findUnique({ where: { id: existing.id, AND: [scope.company] }, select: { id: true } });
      if (!visible) return NextResponse.json({ error: "This company name is already in use." }, { status: 409 });
      return NextResponse.json(
        {
          error: `Company "${existing.name}" already exists. Duplicate companies are not allowed.`,
          existingCompanyId: existing.id,
        },
        { status: 409 }
      );
    }

    const company = await prisma.company.create({
      data: {
        name: parsed.name,
        normalizedName,
        industry: parsed.industry || null,
        city: parsed.city || null,
        website: parsed.website || null,
        source: parsed.source || null,
        assignedStaffId: parsed.assignedStaffId || user.id,
        tags: parsed.tags ?? [],
      },
      include: {
        assignedStaff: { select: { id: true, name: true, role: true } },
        client: { select: { id: true, clientCode: true, status: true } },
        _count: {
          select: { contacts: true, enquiries: true, activities: true },
        },
      },
    });

    return NextResponse.json({ company }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("companies", POSTHandler);


async function DELETEHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("companies:delete");
  if (errorResponse) return errorResponse;

  try {
    const ids = (await request.json().catch(() => null))?.ids;
    if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== "string" || !id.trim())) {
      return NextResponse.json({ error: "Select companies to delete." }, { status: 400 });
    }
    return await deleteCompanies(user, [...new Set<string>(ids)]);
  } catch (error) {
    return handleApiError(error);
  }
}

export const DELETE = withRealtime("companies", DELETEHandler);
