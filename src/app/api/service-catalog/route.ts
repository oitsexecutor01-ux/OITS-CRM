import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { canManageServiceCatalog, catalogCategoriesSchema, updateCatalogSchema } from "@/lib/service-catalog";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const catalog = await prisma.serviceCatalog.findUnique({ where: { id: "main" } });
    if (!catalog) throw new ApiError("Service catalogue setup is pending. Run the database updates.", 503);
    return NextResponse.json({ categories: catalogCategoriesSchema.parse(catalog.categories), version: catalog.version, canManage: canManageServiceCatalog(user) }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
async function PUTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!canManageServiceCatalog(user)) return NextResponse.json({ error: "Only Founder, CEO, Director, GM and HR can manage categories and services." }, { status: 403 });
  try {
    const input = updateCatalogSchema.parse(await request.json());
    const catalog = await prisma.$transaction(async tx => {
      const result = await tx.serviceCatalog.updateMany({ where: { id: "main", version: input.version }, data: {
        categories: input.categories as Prisma.InputJsonValue, version: { increment: 1 },
      } });
      if (!result.count) throw new ApiError("The catalogue changed while you were editing. Reload and apply your changes again.", 409);
      return tx.serviceCatalog.findUniqueOrThrow({ where: { id: "main" } });
    });
    return NextResponse.json({ categories: catalog.categories, version: catalog.version, canManage: true });
  } catch (error) { return handleApiError(error); }
}

export const PUT = withRealtime("services", PUTHandler);
