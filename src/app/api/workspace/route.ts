import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma, systemPrisma } from "@/lib/prisma";
import { storageSummary } from "@/lib/workspace";
import { handleApiError } from "@/lib/api-helpers";
import { withRealtime } from "@/lib/realtime/publish";
export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const compact = new URL(request.url).searchParams.get("compact") === "1";
    const workspace = await prisma.organization.findUniqueOrThrow({ where: { id: user.organizationId },
      select: { id: true, name: true, phone: true, address: true, logo: !compact, customRoles: !compact,
        subscriptionPlan: true, storageUsedBytes: true, storageLimitBytes: true } });
    return NextResponse.json({ workspace: { id: workspace.id, name: workspace.name, phone: workspace.phone,
      address: workspace.address, ...(compact ? {} : { logo: workspace.logo, customRoles: workspace.customRoles }),
      subscriptionPlan: workspace.subscriptionPlan,
      storage: storageSummary(workspace.storageUsedBytes, workspace.storageLimitBytes) }, canManage: user.isOwner }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
async function PATCHHandler(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!user.isOwner) return NextResponse.json({ error: "Only the company owner can change company settings." }, { status: 403 });
  try {
    const data = z.object({ name: z.string().trim().min(2).max(160), phone: z.string().trim().max(40), address: z.string().trim().max(1000),
      logo: z.string().max(200000).refine(v => !v || /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(v), "Use a PNG, JPG or WebP logo.") }).strict().parse(await request.json());
    await systemPrisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${user.organizationId} FOR UPDATE`;
      const current = await tx.organization.findUniqueOrThrow({ where: { id: user.organizationId } });
      const delta = Buffer.byteLength(data.logo) - Buffer.byteLength(current.logo);
      const changed = await tx.organization.updateMany({ where: { id: user.organizationId,
        ...(delta > 0 ? { storageUsedBytes: { lte: current.storageLimitBytes - BigInt(delta) } } : {}) },
        data: { ...data, storageUsedBytes: { increment: delta } } });
      if (!changed.count) throw new Error("CRM_STORAGE_LIMIT");
    });
    return NextResponse.json({ ok: true });
  } catch (error) { return handleApiError(error); }
}
export const PATCH = withRealtime("team", PATCHHandler, { deferPublish: true });
