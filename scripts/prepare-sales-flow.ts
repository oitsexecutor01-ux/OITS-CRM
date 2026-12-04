import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";

// Match `next dev`: .env.local takes priority over .env. Prisma's CLI alone
// loads only .env, which can otherwise update a different database.
loadEnvConfig(process.cwd(), true);
const require = createRequire(import.meta.url);
try {
  execFileSync(process.execPath, [
    require.resolve("prisma/build/index.js"), "db", "execute",
    "--file", resolve("prisma/updates/20261204_sales_flow.sql"),
    "--schema", resolve("prisma/schema.prisma"),
  ], { stdio: "inherit", env: process.env });
  console.log("[CRM] Sales flow database update applied.");
} catch {
  console.error("[CRM] Sales flow database setup failed. Check the Neon connection, then run npm run db:update:sales-flow. Existing records have not been reset.");
  process.exitCode = 1;
}
