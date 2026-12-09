import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { loadEnvConfig } = require("@next/env");
const webpush = require("web-push");
loadEnvConfig(process.cwd());
const publicKey = process.env.VAPID_PUBLIC_KEY || process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
const privateKey = process.env.VAPID_PRIVATE_KEY;
if (Boolean(publicKey) !== Boolean(privateKey)) throw new Error("Incomplete VAPID pair. Restore both matching keys before running setup.");
const keys = publicKey ? { publicKey, privateKey } : webpush.generateVAPIDKeys();
webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:admin@oits.in", keys.publicKey, keys.privateKey);
const values = { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: process.env.VAPID_SUBJECT || "mailto:admin@oits.in", CRON_SECRET: process.env.CRON_SECRET || randomBytes(32).toString("hex") };
let contents = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
for (const [name, value] of Object.entries(values)) {
  const line = `${name}=${JSON.stringify(value)}`;
  const regex = new RegExp(`^${name}=.*$`, "m");
  contents = regex.test(contents) ? contents.replace(regex, line) : `${contents}\n${line}\n`;
}
writeFileSync(".env.local", contents, { mode: 0o600 });
console.log("Push credentials configured in .env.local. Existing keys preserved. Restart the app; never commit private credentials.");
