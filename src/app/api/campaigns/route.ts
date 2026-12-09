import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { crmReadScopes } from "@/lib/org-access";
import { handleApiError } from "@/lib/api-helpers";
import { campaignSchema } from "@/lib/campaigns";
import { campaignModel, createCampaign } from "@/lib/campaign-access";

export async function GET() {
  const { user, errorResponse } = await requireAuth("leads:read");
  if (errorResponse) return errorResponse;
  try {
    const scope = await crmReadScopes(user);
    const campaigns = await campaignModel().findMany({
      where: { ownerId: scope.ownerIds },
      include: { owner: { select: { name: true } }, _count: { select: { members: { where: { dataRecord: { ownerId: scope.ownerIds, company: scope.sheetCompany } } } } } },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    });
    return NextResponse.json({ campaigns });
  } catch (error) { return handleApiError(error); }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;
  try {
    const input = campaignSchema.parse(await request.json());
    return NextResponse.json(await createCampaign(user, input), { status: 201 });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("campaigns", POSTHandler);
