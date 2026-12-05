import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { crmReadScopes } from "./org-access";
import { dataFolders } from "./data-folders";
import { ApiError } from "./api-helpers";
import type { OrgAccount } from "./organization";

export async function deleteData(user: OrgAccount, folderIds?: string[]) {
  return prisma.$transaction(async tx => {
    // Serialize against bulk imports so folder removal and row inserts cannot race.
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(843201)::text AS locked`;
    const scope = await crmReadScopes(user, tx);
    if (folderIds) {
      const folders = await dataFolders(tx).findMany({ where: { id: { in: folderIds }, ownerId: scope.ownerIds }, select: { id: true } });
      if (folders.length !== folderIds.length) throw new ApiError("One or more folders are unavailable or outside your team.", 404);
    }
    const records = await tx.dataRecord.deleteMany({ where: {
      ownerId: scope.ownerIds, company: scope.sheetCompany,
      ...(folderIds ? { folderId: { in: folderIds } } : {}),
    } });
    const folders = folderIds ? await dataFolders(tx).deleteMany({ where: { id: { in: folderIds }, ownerId: scope.ownerIds } }) : { count: 0 };
    return { deletedRecords: records.count, deletedFolders: folders.count };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 30000 });
}
