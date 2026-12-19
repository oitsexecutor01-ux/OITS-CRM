import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { loadEnvConfig } from "@next/env";
import { subscriptionQuotaSql } from "./subscription-quota-sql";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
const require = createRequire(import.meta.url);
const planColumn = readFileSync("prisma/updates/20261218_subscription_plan.sql", "utf8");
const billingSchema = readFileSync("prisma/updates/20261219_subscription_billing.sql", "utf8");
execFileSync(process.execPath, [require.resolve("prisma/build/index.js"), "db", "execute", "--stdin", "--schema", "prisma/schema.prisma"], {
  input: `BEGIN;\n${planColumn}\n${billingSchema}\n${subscriptionQuotaSql()}\nCOMMIT;`,
  stdio: ["pipe", "inherit", "inherit"],
});
