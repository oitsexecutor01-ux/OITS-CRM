import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";

export async function GET() {
  const { user, errorResponse } = await requireAuth("imports:read");
  if (errorResponse) return errorResponse;

  try {
    const batches = await prisma.importBatch.findMany({
      where: { importedById: (await crmReadScopes(user)).ownerIds },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        importedBy: { select: { id: true, name: true, email: true, role: true } },
      },
    });
    return NextResponse.json({ batches });
  } catch (error) {
    return handleApiError(error);
  }
}
