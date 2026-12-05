import { Prisma, PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaSchemaKey: string | undefined;
};

// Fast Refresh preserves globals after `prisma generate`. A client created with
// the previous schema does not have newly generated model delegates or fields.
const schemaKey = JSON.stringify(Prisma.dmmf.datamodel);
if (globalForPrisma.prisma && (globalForPrisma.prismaSchemaKey !== schemaKey ||
    (Prisma.dmmf.datamodel.models.some(model => model.name === "DataFolder") && !globalForPrisma.prisma.dataFolder))) {
  // Existing background workers may still hold the previous instance. Do not
  // disconnect it while their requests are in flight.
  globalForPrisma.prisma = undefined;
}

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  globalForPrisma.prismaSchemaKey = schemaKey;
}
