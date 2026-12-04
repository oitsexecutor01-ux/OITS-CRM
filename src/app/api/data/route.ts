import { saveProfileContacts, profileContacts, primaryProfileContact } from "@/lib/profile-contact";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { crmReadScopes } from "@/lib/org-access";
import { canManageDataRecord } from "@/lib/work-permissions";
import { hasPermission } from "@/lib/rbac";
import { createClientSchema, normalizeCompanyName } from "@/lib/validators";
import { ApiError, handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("leads:read");
  if (errorResponse) return errorResponse;
  try {
    const scope = await crmReadScopes(user);
    const search = new URL(request.url).searchParams.get("search")?.trim();
    const records = await prisma.dataRecord.findMany({
      where: {
        ownerId: scope.ownerIds,
        company: scope.sheetCompany,
        ...(search ? { OR: [
          ...["name", "city", "industry", "website"].map(field => ({ company: { [field]: { contains: search, mode: "insensitive" as const } } })),
          { company: { contacts: { some: { OR: ["name", "phone", "whatsappNumber", "email", "jobTitle"].map(field => ({ [field]: { contains: search, mode: "insensitive" as const } })) } } } },
          { owner: { name: { contains: search, mode: "insensitive" as const } } },
          ...["service", "agreedScope", "acceptedQuoteRef"].map(field => ({ payload: { path: [field], string_contains: search, mode: "insensitive" as const } })),
        ] } : {}),
      },
      include: { company: true, owner: { select: { name: true } }, lead: { where: scope.lead, select: { id: true } } },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({ records: records.map(record => ({
      ...record,
      canManage: hasPermission(user.role, "leads:write") && canManageDataRecord(user, record.ownerId, scope.ownerIds?.in),
    })) });
  } catch (error) { return handleApiError(error); }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;
  try {
    const parsed = createClientSchema.parse(await request.json());
    const record = await prisma.$transaction(async (tx) => {
      const scope = await crmReadScopes(user, tx);
      let company;
      if (parsed.mode === "EXISTING_COMPANY") {
        if (!parsed.companyId) throw new ApiError("Please select a company.");
        company = await tx.company.findUnique({ where: { id: parsed.companyId, AND: [scope.company] } });
        if (!company) throw new ApiError("Company not found.", 404);
      } else {
        if (!parsed.companyName || parsed.companyName.trim().length < 2) throw new ApiError("Company name is required.");
        const normalizedName = normalizeCompanyName(parsed.companyName);
        company = await tx.company.findUnique({ where: { normalizedName, AND: [scope.company] } });
        if (!company) company = await tx.company.create({ data: {
          name: parsed.companyName.trim(), normalizedName,
          industry: parsed.industry, city: parsed.city, assignedStaffId: user.id, source: "Data",
        } });
      }
      // Both existing-company lookups already enforce scope.company, including
      // the full reporting subtree. A legacy owner-only check blocks superiors.
      await saveProfileContacts(tx, company.id, parsed);
      if (parsed.location || parsed.website) await tx.company.update({ where: { id: company.id }, data: {
        ...parsed.location, ...(parsed.website ? { website: parsed.website } : {}), ...(parsed.location ? { locationUpdatedById: user.id, locationUpdatedAt: new Date() } : {}),
      } });
      return tx.dataRecord.create({ data: {
        ownerId: user.id, companyId: company.id,
        payload: { ...parsed, contacts: profileContacts(parsed), contact: primaryProfileContact(parsed), companyId: company.id, companyName: company.name, industry: company.industry } as Prisma.InputJsonObject,
      } });
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      // Contact + GPS saves need several database round trips. The default
      // five-second transaction can expire before DataRecord is inserted.
      maxWait: 10000,
      timeout: 30000,
    });
    return NextResponse.json({ record }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}
