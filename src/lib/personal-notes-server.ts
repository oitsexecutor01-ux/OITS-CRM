import { prisma } from "./prisma";
import { ApiError } from "./api-helpers";
import type { Prisma } from "@prisma/client";

export function personalNotes(db: Prisma.TransactionClient = prisma) {
  if (!db.personalNote) throw new ApiError("My Notes needs a CRM server restart. Stop the server, then run npm run dev and refresh this page.", 503);
  return db.personalNote;
}
