import { NextResponse } from "next/server";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";
import { campaignModel } from "@/lib/campaign-access";
import { listCampaignRecords } from "@/lib/campaign-records";
import { campaignAllowsRecordType, CAMPAIGN_RECORD_PERMISSIONS, campaignRecordTypeSchema } from "@/lib/campaigns";
import { crmReadScopes } from "@/lib/org-access";
import { prisma } from "@/lib/prisma";
import { hasUserPermission } from "@/lib/rbac";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("leads:read");
  if (errorResponse) return errorResponse;
  try {
    const params = new URL(request.url).searchParams;
    const type = campaignRecordTypeSchema.parse(params.get("type"));
    const campaignId = params.get("campaignId") || undefined;
    const members = params.get("members") === "1";
    if (!hasUserPermission(user, CAMPAIGN_RECORD_PERMISSIONS[type]) || (!members && !hasUserPermission(user, "leads:write"))) {
      throw new ApiError("You cannot access these records.", 403);
    }
    const scope = await crmReadScopes(user);
    if (members && !campaignId) throw new ApiError("Choose a campaign.");
    if (campaignId) {
      const campaign = await campaignModel().findFirst({ where: { id: campaignId, ownerId: scope.ownerIds }, select: { source: true } });
      if (!campaign) throw new ApiError("Campaign not found.", 404);
      if (!members && !campaignAllowsRecordType(campaign.source, type)) {
        throw new ApiError("This campaign only accepts CRM records from its source page.", 409);
      }
    }
    const records = await listCampaignRecords(prisma, scope, type, user.organizationId, campaignId, members);
    return NextResponse.json({ records }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
