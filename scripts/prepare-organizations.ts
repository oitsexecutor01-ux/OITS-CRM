import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd(), true);
const require = createRequire(import.meta.url);
try {
  execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "execute", "--file", resolve("prisma/updates/20261209_organizations.sql"), "--schema", resolve("prisma/schema.prisma")], { stdio: "inherit", env: process.env });
  execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "execute", "--file", resolve("prisma/updates/20261210_platform_admin.sql"), "--schema", resolve("prisma/schema.prisma")], { stdio: "inherit", env: process.env });
  console.log("[CRM] Company isolation and storage quota migration applied. Existing records preserved.");
} catch { console.error("[CRM] Company migration failed. Existing data has not been reset. Check the database connection and retry npm run db:update:organizations."); process.exitCode = 1; }
