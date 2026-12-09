import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { locationSchema } from "@/lib/location";
import { assertLinkedWork } from "@/lib/work-access";
import { handleApiError } from "@/lib/api-helpers";

async function PATCHHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth("companies:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await context.params;
    const location = locationSchema.parse(await request.json());
    const company = await prisma.$transaction(async (tx) => {
      await assertLinkedWork(tx, user, { companyId: id });
      return tx.company.update({ where: { id }, data: { ...location, locationUpdatedById: user.id, locationUpdatedAt: new Date() } });
    });
    return NextResponse.json({ company });
  } catch (error) { return handleApiError(error); }
}

export const PATCH = withRealtime("companies", PATCHHandler);
