import * as generated from "@prisma/client";
import { resolve } from "node:path";

type Runtime = typeof generated;
function supportsCurrentSchema(runtime: Runtime) {
  const models = runtime.Prisma.dmmf.datamodel.models;
  return models.some(model => model.name === "CalendarEntry") &&
    models.some(model => model.name === "WhatsAppConnection") &&
    models.some(model => model.name === "FeatureLaunch") &&
    models.some(model => model.name === "FinanceTransaction") &&
    models.some(model => model.name === "SupportTicket") &&
    models.some(model => model.name === "CampaignRecord") &&
    models.some(model => model.name === "Campaign" && model.fields.some(field => field.name === "source")) &&
    models.some(model => model.name === "Organization" && model.fields.some(field => field.name === "isSuspended")) &&
    models.some(model => model.name === "User" && model.fields.some(field => field.name === "organizationId") && model.fields.some(field => field.name === "shiftStart")) &&
    models.some(model => model.name === "Attendance" && model.fields.some(field => field.name === "shiftStart"));
}

// Next dev keeps external modules in Node's cache even after prisma generate.
// Creating another instance of the cached constructor still uses the old schema.
export function loadPrismaRuntime(current: Runtime = generated): Runtime {
  if (supportsCurrentSchema(current)) return current;
  if (process.env.NODE_ENV !== "production" && typeof process.getBuiltinModule === "function") {
    // Obtain native require at runtime: Webpack rewrites statically imported
    // createRequire calls into module-context objects that cannot reload Prisma.
    const nativeModule = process.getBuiltinModule("module");
    const projectRequire = nativeModule.createRequire(resolve(process.cwd(), "package.json"));
    // Leave runtime/library and existing clients intact for in-flight requests.
    // Only reload the generated entry points from disk.
    for (const entry of ["@prisma/client", "@prisma/client/default", ".prisma/client/default", ".prisma/client/index"]) {
      try { delete projectRequire.cache[projectRequire.resolve(entry)]; } catch { /* Alternate package layouts may omit an entry. */ }
    }
    const refreshed = projectRequire("@prisma/client") as Runtime;
    if (supportsCurrentSchema(refreshed)) return refreshed;
  }
  throw new Error("CRM_CLIENT_RESTART_REQUIRED: Run npx prisma generate, then restart the CRM server with npm run dev.");
}
