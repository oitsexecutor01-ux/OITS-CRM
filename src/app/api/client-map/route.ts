import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";

export async function GET() {
  const { user, errorResponse } = await requireAuth("clients:read");
  if (errorResponse) return errorResponse;
  try {
    const scope = await crmReadScopes(user);
    const locations = await prisma.company.findMany({
      where: scope.company,
      orderBy: { updatedAt: "desc" },
      select: {
        id: true, name: true, industry: true, address: true, city: true, state: true,
        postalCode: true, country: true, latitude: true, longitude: true,
        locationUpdatedAt: true,
        locationUpdatedBy: { select: { id: true, name: true, role: true } },
        assignedStaff: { select: { id: true, name: true, role: true } },
        client: { where: scope.client, select: { id: true, clientCode: true, status: true } },
      },
    });
    return NextResponse.json({ locations });
  } catch (error) { return handleApiError(error); }
}
