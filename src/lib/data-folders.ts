import type { Prisma } from "@prisma/client";
import { ApiError } from "./api-helpers";
import { prisma } from "./prisma";

// Next's external Prisma module can stay cached after prisma generate.
// Check the delegate before using it so a stale server returns an actionable
// setup error instead of a TypeError and generic HTTP 500.
export function dataFolders(db: Prisma.TransactionClient = prisma) {
  if (!db.dataFolder) {
    throw new ApiError("Folder update needs a CRM server restart. Stop the server, then run npm run dev and refresh this page.", 503);
  }
  return db.dataFolder;
}
