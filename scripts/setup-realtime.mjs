import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import nextEnv from "@next/env";
const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());
const values = {
  REALTIME_SECRET: process.env.REALTIME_SECRET || randomBytes(32).toString("hex"),
  NEXT_PUBLIC_REALTIME_URL: process.env.NEXT_PUBLIC_REALTIME_URL || "http://localhost:4001",
  REALTIME_PUBLISH_URL: process.env.REALTIME_PUBLISH_URL || "http://127.0.0.1:4001",
  REALTIME_ALLOWED_ORIGINS: process.env.REALTIME_ALLOWED_ORIGINS || "http://localhost:3000,http://127.0.0.1:3000",
};
let contents = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
for (const [key, value] of Object.entries(values)) {
  const regex = new RegExp(`^${key}=.*$`, "m");
  const line = `${key}=${JSON.stringify(value)}`;
  contents = regex.test(contents) ? contents.replace(regex, line) : `${contents}\n${line}\n`;
}
writeFileSync(".env.local", contents, { mode: 0o600 });
console.log("Local realtime configuration saved. Restart CRM and run npm run realtime in a second terminal.");
