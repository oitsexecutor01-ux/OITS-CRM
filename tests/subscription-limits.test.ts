import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { subscriptionQuotaSql } from "../scripts/subscription-quota-sql";
import { planLimits, quotaNotice } from "../src/lib/subscription-limits";
import { handleApiError } from "../src/lib/api-helpers";

test("subscription quotas apply per company on inserts, bulk writes, reopens, upgrades and downgrades", async () => {
  const db = new PGlite();
  const resources = ["User", "DataRecord", "Campaign", "CampaignMember", "Lead", "Enquiry", "Client", "FollowUp", "StaffTask"] as const;
  try {
    await db.exec(`CREATE TABLE "Organization"(id text primary key, "subscriptionPlan" text);
      INSERT INTO "Organization" VALUES ('a','starter'),('b','starter');`);
    for (const key of resources) {
      await db.exec(`CREATE TABLE "${key}"(id serial primary key, "organizationId" text DEFAULT 'a', "archivedAt" timestamp, status text DEFAULT '${key === "Campaign" ? "PLANNED" : key === "FollowUp" ? "PENDING" : "NEW"}', stage text DEFAULT 'NEW', "campaignId" text DEFAULT 'c');`);
    }
    await db.exec(subscriptionQuotaSql());
    for (const key of resources) {
      const max = planLimits.starter[key];
      await db.exec(`INSERT INTO "${key}" ("organizationId") SELECT 'a' FROM generate_series(1,${max});`);
      await assert.rejects(db.exec(`INSERT INTO "${key}" DEFAULT VALUES`), new RegExp(`CRM_PLAN_LIMIT\\|starter\\|${key}`));
      await db.exec(`INSERT INTO "${key}" ("organizationId") VALUES ('b');`);
    }
    await db.exec(`UPDATE "User" SET "archivedAt" = now() WHERE id=1; INSERT INTO "User" DEFAULT VALUES;`);
    await assert.rejects(db.exec(`UPDATE "User" SET "archivedAt"=NULL WHERE id=1`), /CRM_PLAN_LIMIT/);
    await db.exec(`UPDATE "Campaign" SET status='COMPLETED' WHERE id=1; INSERT INTO "Campaign" DEFAULT VALUES;`);
    await assert.rejects(db.exec(`UPDATE "Campaign" SET status='PLANNED' WHERE id=1`), /CRM_PLAN_LIMIT/);
    await db.exec(`INSERT INTO "CampaignMember" ("campaignId") VALUES ('another'); UPDATE "Organization" SET "subscriptionPlan"='plus' WHERE id='a';
      INSERT INTO "User" ("organizationId") SELECT 'a' FROM generate_series(1,7);`);
    await assert.rejects(db.exec(`INSERT INTO "User" DEFAULT VALUES`), /CRM_PLAN_LIMIT\|plus\|User/);
    await db.exec(`UPDATE "Organization" SET "subscriptionPlan"='team' WHERE id='a'; INSERT INTO "User" DEFAULT VALUES;
      UPDATE "Organization" SET "subscriptionPlan"='starter' WHERE id='a'; UPDATE "User" SET status='edited' WHERE id=2;`);
    for (const plan of ["starter","plus"] as const) {
      const response = handleApiError(new Error(`database CRM_PLAN_LIMIT|${plan}|User|`));
      assert.equal(response.status, 402);
      assert.deepEqual(await response.json(), quotaNotice(plan, "User"));
    }
  } finally { await db.close(); }
});

test("monthly call allowance counts connected minutes in the current IST month by call type", async () => {
  const { callMinutesExhausted } = await import("../src/lib/call-allowance");
  const monthStart = Date.parse("2026-12-01T00:00:00+05:30");
  const now = monthStart + 60 * 60_000;
  const call = { type: "CHAT_CALL", id: "system-call:test", channel: "personal:a:b", mode: "audio", callerId: "a", callerName: "A",
    createdAt: monthStart - 120_000, answeredAt: monthStart - 60_000, endedAt: now, reason: "ended", participants: {}, declined: [] };
  const tx = { chatMessage: { findMany: async () => [{ id: call.id, senderId: null, body: JSON.stringify(call) }] } } as unknown as import("@prisma/client").Prisma.TransactionClient;
  assert.equal(await callMinutesExhausted(tx, "a", "starter", "audio", now), true);
  assert.equal(await callMinutesExhausted(tx, "a", "plus", "audio", now), false);
  assert.equal(await callMinutesExhausted(tx, "a", "starter", "video", now), false);
  call.endedAt -= 1;
  assert.equal(await callMinutesExhausted(tx, "a", "starter", "audio", now), false);
});
