import { withRealtime } from "@/lib/realtime/publish";
import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { campaignModel } from "@/lib/campaign-access";
import { z } from "zod";
import { addCampaignRecords } from "@/lib/campaign-records";
import { campaignAllowsRecordType, campaignRecordSelectionSchema, campaignMembersSchema } from "@/lib/campaigns";
import { crmReadScopes } from "@/lib/org-access";
import { prisma } from "@/lib/prisma";

async function POSTHandler(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await params;
    const input = z.union([campaignMembersSchema, z.object({ crmSelection: campaignRecordSelectionSchema }).strict()]).parse(await request.json());
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(843201)::text AS locked`;
      const scope = await crmReadScopes(user, tx);
      const campaign = await campaignModel(tx).findFirst({ where: { id, ownerId: scope.ownerIds } });
      if (!campaign) throw new ApiError("Campaign not found.", 404);
      if ("crmSelection" in input) {
        if (!campaignAllowsRecordType(campaign.source, input.crmSelection.type)) {
          throw new ApiError("This campaign only accepts CRM records from its source page.", 409);
        }
        const addedRecords = await addCampaignRecords(tx, id, scope, user, input.crmSelection);
        return { campaign, addedRecords };
      }
      const { recordIds } = input;
      const count = await tx.dataRecord.count({ where: { id: { in: recordIds }, ownerId: scope.ownerIds, company: scope.sheetCompany } });
      if (count !== recordIds.length) throw new ApiError("Some selected Data records were removed or are outside your team. Refresh Data and try again.", 409);
      let addedRecords = 0;
      for (let offset = 0; offset < recordIds.length; offset += 1000) {
        const added = await tx.campaignMember.createMany({ data: recordIds.slice(offset, offset + 1000).map(dataRecordId => ({ campaignId: id, dataRecordId })), skipDuplicates: true });
        addedRecords += added.count;
      }
      return { campaign, addedRecords };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 60000 });
    return NextResponse.json(result);
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("campaigns", POSTHandler);
