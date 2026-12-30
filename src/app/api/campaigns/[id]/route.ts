import { withRealtime } from "@/lib/realtime/publish";
import { canManageDataRecord } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";
import { z } from "zod";
import { campaignEditSchema } from "@/lib/campaigns";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { crmReadScopes } from "@/lib/org-access";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { campaignAudienceCounts, campaignModel } from "@/lib/campaign-access";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth("leads:read");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await params;
    const scope = await crmReadScopes(user);
    const campaign = await campaignModel().findFirst({ where: { id, ownerId: scope.ownerIds }, include: { owner: { select: { name: true } }, _count: campaignAudienceCounts(user, scope) } });
    if (!campaign) throw new ApiError("Campaign not found.", 404);
    if (new URL(request.url).searchParams.get("summary") === "1") return NextResponse.json({ campaign });
    const records = await prisma.dataRecord.findMany({
      where: { campaigns: { some: { campaignId: id } }, ownerId: scope.ownerIds, company: scope.sheetCompany },
      include: { company: true, owner: { select: { name: true } }, lead: { where: scope.lead, select: { id: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    });
    return NextResponse.json({ campaign, records: records.map(record => ({ ...record, canManage: hasUserPermission(user, "leads:write") && canManageDataRecord(user, record.ownerId, scope.ownerIds?.in) })) });
  } catch (error) { return handleApiError(error); }
}

async function PATCHHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await params;
    const input = campaignEditSchema.parse(await request.json());
    const scope = await crmReadScopes(user);
    const campaign = await campaignModel().update({
      where: { id, ownerId: scope.ownerIds },
      data: { ...input, date: new Date(`${input.date}T00:00:00.000Z`) },
    });
    return NextResponse.json({ campaign });
  } catch (error) { return handleApiError(error); }
}

async function DELETEHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await params;
    z.object({ confirm: z.literal(true) }).strict().parse(await request.json());
    const scope = await crmReadScopes(user);
    const result = await campaignModel().deleteMany({ where: { id, ownerId: scope.ownerIds } });
    if (!result.count) throw new ApiError("Campaign not found.", 404);
    return NextResponse.json({ deleted: true });
  } catch (error) { return handleApiError(error); }
}

export const PATCH = withRealtime("campaigns", PATCHHandler);
export const DELETE = withRealtime("campaigns", DELETEHandler);
