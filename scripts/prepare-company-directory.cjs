// Only run this additive update against the production deployment's own database.
if (process.env.VERCEL === "1" && process.env.VERCEL_ENV === "production") {
  const { execFileSync } = require("node:child_process");
  const { resolve } = require("node:path");
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error("Set DATABASE_URL in Vercel Production before building CRM.");
  }
  execFileSync(process.execPath, [
    require.resolve("prisma/build/index.js"),
    "db", "execute", "--schema", resolve("prisma/schema.prisma"),
    "--file", resolve("prisma/updates/20261216_company_directory.sql"),
  ], { stdio: "inherit" });
}
