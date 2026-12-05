import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ApiError } from "./api-helpers";
import { crmReadScopes } from "./org-access";
import type { OrgAccount } from "./organization";
import { campaignSchema } from "./campaigns";

export function campaignModel(db: Prisma.TransactionClient = prisma) {
  if (!db.campaign || !db.campaignMember) throw new ApiError("Campaign update needs a CRM server restart. Stop the server, then run npm run dev and refresh this page.", 503);
  return db.campaign;
}

export async function createCampaign(user: OrgAccount, input: ReturnType<typeof campaignSchema.parse>) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(843201)::text AS locked`;
    const model = campaignModel(tx);
    const scope = await crmReadScopes(user, tx);
    const count = await tx.dataRecord.count({ where: { id: { in: input.recordIds }, ownerId: scope.ownerIds, company: scope.sheetCompany } });
    if (count !== input.recordIds.length) throw new ApiError("Some selected Data records were removed or are outside your team. Refresh Data and try again.", 409);
    const campaign = await model.create({ data: {
      name: input.name, date: new Date(`${input.date}T00:00:00.000Z`), channel: input.channel,
      status: input.status, notes: input.notes, ownerId: user.id,
    } });
    for (let offset = 0; offset < input.recordIds.length; offset += 1000) {
      await tx.campaignMember.createMany({ data: input.recordIds.slice(offset, offset + 1000).map(dataRecordId => ({ campaignId: campaign.id, dataRecordId })) });
    }
    return { campaign, recordCount: count };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 60000 });
}
