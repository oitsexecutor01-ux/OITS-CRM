import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { GET as listCompanies } from "../src/app/api/platform-admin/companies/route";
import { GET as getCompany, PATCH } from "../src/app/api/platform-admin/companies/[id]/route";
import { systemPrisma } from "../src/lib/prisma";
import { PLATFORM_COOKIE, signPlatformToken, platformCredentials } from "../src/lib/platform-admin-auth";
import {
  calculatePeriodEnd,
  computePaymentStatus,
  computeRenewalStatus,
  type VerifiedPaymentInput,
} from "../src/lib/subscription-billing";

function makePayment(overrides: Partial<VerifiedPaymentInput> = {}): VerifiedPaymentInput {
  return {
    id: "pay-row-1",
    plan: "plus",
    billingPeriod: "monthly",
    amountPaise: 29900,
    currency: "INR",
    status: "captured",
    verified: true,
    provider: "razorpay_test",
    orderId: "order_123",
    paymentId: "pay_123",
    invoiceRef: "INV-2026-001",
    periodStart: new Date("2026-12-01T00:00:00.000Z"),
    periodEnd: new Date("2027-01-01T00:00:00.000Z"),
    verifiedAt: new Date("2026-12-01T00:00:00.000Z"),
    createdAt: new Date("2026-12-01T00:00:00.000Z"),
    ...overrides,
  };
}

test("only Platform Admin can apply an admin override with reason, valid dates, and audit log", async (t) => {
  const originalTx = systemPrisma.$transaction;
  const orgUpdates: unknown[] = [];
  const auditCreates: unknown[] = [];
  const paymentWrites: unknown[] = [];

  const existingOrg = {
    id: "company-b",
    isSuspended: false,
    disabledModules: [] as string[],
    subscriptionPlan: "starter",
    subscriptionBillingPeriod: null as string | null,
    subscriptionStartDate: null as Date | null,
    subscriptionEndDate: null as Date | null,
    subscriptionSource: "DEFAULT",
  };

  Reflect.set(systemPrisma, "$transaction", async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      organization: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === "company-b" ? existingOrg : null,
        update: async (args: unknown) => {
          orgUpdates.push(args);
          return existingOrg;
        },
      },
      subscriptionAuditLog: {
        create: async (args: { data: Record<string, unknown> }) => {
          auditCreates.push(args);
          return { id: "audit-1", ...args.data, createdAt: new Date("2026-12-19T10:00:00.000Z") };
        },
      },
      subscriptionPayment: {
        create: async (args: unknown) => {
          paymentWrites.push(args);
          return args;
        },
      },
    })
  );
  t.after(() => Reflect.set(systemPrisma, "$transaction", originalTx));

  const context = { params: Promise.resolve({ id: "company-b" }) };
  const token = await signPlatformToken();
  const makeRequest = (body: unknown, opts?: { token?: string; origin?: string }) =>
    new Request("http://localhost/api/platform-admin/companies/company-b", {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(opts?.token ? { cookie: `${PLATFORM_COOKIE}=${opts.token}` } : {}),
        ...(opts?.origin ? { origin: opts.origin } : {}),
      },
      body: JSON.stringify(body),
    });

  // 1. Unauthenticated -> 401
  assert.equal((await PATCH(makeRequest({ subscriptionPlan: "plus", reason: "Partner demo" }), context)).status, 401);
  // 2. Cross-origin -> 403
  assert.equal(
    (await PATCH(makeRequest({ subscriptionPlan: "plus", reason: "Partner demo" }, { token, origin: "https://evil.example" }), context)).status,
    403
  );
  // 3. Unsupported plan -> 400
  assert.equal((await PATCH(makeRequest({ subscriptionPlan: "enterprise", reason: "Upgrade" }, { token }), context)).status, 400);
  // 4. Missing reason -> 400
  assert.equal((await PATCH(makeRequest({ subscriptionPlan: "plus" }, { token }), context)).status, 400);
  // 5. Invalid date order (end < start) -> 400
  assert.equal(
    (
      await PATCH(
        makeRequest(
          {
            subscriptionPlan: "plus",
            subscriptionStartDate: "2026-12-20",
            subscriptionEndDate: "2026-12-10",
            reason: "Backdated error",
          },
          { token }
        ),
        context
      )
    ).status,
    400
  );
  // 6. Unknown field -> 400 (strict schema)
  assert.equal(
    (await PATCH(makeRequest({ subscriptionPlan: "plus", reason: "Upgrade", paymentStatus: "paid" }, { token }), context)).status,
    400
  );
  assert.equal(orgUpdates.length, 0);
  assert.equal(auditCreates.length, 0);

  // 7. Valid admin override succeeds and logs audit entry without touching payments
  const response = await PATCH(
    makeRequest(
      {
        subscriptionPlan: "plus",
        subscriptionBillingPeriod: "monthly",
        subscriptionStartDate: "2026-12-19",
        subscriptionEndDate: "2027-01-19",
        reason: "Comp upgrade for partner demo",
      },
      { token }
    ),
    context
  );
  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.subscriptionPlan, "plus");
  assert.equal(payload.subscriptionBillingPeriod, "monthly");
  assert.equal(payload.subscriptionSource, "ADMIN_OVERRIDE");
  assert.equal(orgUpdates.length, 1);
  assert.deepEqual(orgUpdates[0], {
    where: { id: "company-b" },
    data: {
      subscriptionPlan: "plus",
      subscriptionBillingPeriod: "monthly",
      subscriptionStartDate: new Date("2026-12-19T00:00:00.000Z"),
      subscriptionEndDate: new Date("2027-01-19T00:00:00.000Z"),
      subscriptionSource: "ADMIN_OVERRIDE",
    },
  });
  assert.equal(auditCreates.length, 1);
  const auditData = (auditCreates[0] as { data: Record<string, string> }).data;
  assert.equal(auditData.organizationId, "company-b");
  assert.equal(auditData.changeSource, "ADMIN_OVERRIDE");
  assert.equal(auditData.actorType, "PLATFORM_ADMIN");
  assert.equal(auditData.actorEmail, platformCredentials().email);
  assert.equal(auditData.reason, "Comp upgrade for partner demo");
  assert.equal(JSON.parse(auditData.oldValue).subscriptionPlan, "starter");
  assert.equal(JSON.parse(auditData.newValue).subscriptionPlan, "plus");
  // Never creates a fake payment record
  assert.equal(paymentWrites.length, 0);
});

test("payment status is derived strictly from verified payment records", () => {
  const now = new Date("2026-12-19T12:00:00.000Z");

  // Admin override to Team with NO payments -> unpaid (NOT paid!)
  assert.equal(
    computePaymentStatus({ plan: "team", subscriptionEndDate: "2027-01-19T00:00:00.000Z", payments: [], now }).status,
    "unpaid"
  );

  // Unverified payment with status=captured -> unpaid (NOT paid!)
  assert.equal(
    computePaymentStatus({
      plan: "plus",
      subscriptionEndDate: "2027-01-01T00:00:00.000Z",
      payments: [makePayment({ verified: false, status: "captured" })],
      now,
    }).status,
    "unpaid"
  );

  // Verified payment for Plus, active period -> paid + invoice reference
  const paidResult = computePaymentStatus({
    plan: "plus",
    subscriptionEndDate: "2027-01-01T00:00:00.000Z",
    payments: [makePayment()],
    now,
  });
  assert.equal(paidResult.status, "paid");
  assert.equal(paidResult.invoiceRef, "INV-2026-001");

  // Verified payment for Plus, but admin overrode plan to Team -> unpaid (NOT paid!)
  assert.equal(
    computePaymentStatus({
      plan: "team",
      subscriptionEndDate: "2027-01-01T00:00:00.000Z",
      payments: [makePayment({ plan: "plus" })],
      now,
    }).status,
    "unpaid"
  );

  // Verified payment for Plus, end date passed -> past_due
  assert.equal(
    computePaymentStatus({
      plan: "plus",
      subscriptionEndDate: "2026-12-01T00:00:00.000Z",
      payments: [makePayment()],
      now,
    }).status,
    "past_due"
  );

  // Verified refunded payment -> refunded
  assert.equal(
    computePaymentStatus({
      plan: "plus",
      subscriptionEndDate: "2027-01-01T00:00:00.000Z",
      payments: [makePayment({ status: "refunded" })],
      now,
    }).status,
    "refunded"
  );

  // Starter plan with no payment -> free
  assert.equal(
    computePaymentStatus({ plan: "starter", subscriptionEndDate: null, payments: [], now }).status,
    "free"
  );
});

test("renewal status flags expiring soon and expired subscriptions clearly", () => {
  const now = new Date("2026-12-19T00:00:00.000Z");

  assert.equal(computeRenewalStatus({ plan: "starter", subscriptionEndDate: null, now }).status, "none");
  assert.equal(computeRenewalStatus({ plan: "plus", subscriptionEndDate: "2026-12-18T00:00:00.000Z", now }).status, "expired");
  assert.equal(computeRenewalStatus({ plan: "plus", subscriptionEndDate: "2026-12-22T00:00:00.000Z", now }).status, "expiring_soon");
  assert.equal(computeRenewalStatus({ plan: "plus", subscriptionEndDate: "2027-01-19T00:00:00.000Z", now }).status, "active");

  assert.equal(
    calculatePeriodEnd(new Date("2026-12-19T00:00:00.000Z"), "monthly").toISOString(),
    "2027-01-19T00:00:00.000Z"
  );
  assert.equal(
    calculatePeriodEnd(new Date("2026-12-19T00:00:00.000Z"), "yearly").toISOString(),
    "2027-12-19T00:00:00.000Z"
  );
});

test("company list and detail isolate payment records and audit logs per organization", async (t) => {
  const orgFindMany = systemPrisma.organization.findMany;
  const orgFindUnique = systemPrisma.organization.findUnique;
  const orgCount = systemPrisma.organization.count;
  const orgAgg = systemPrisma.organization.aggregate;
  const userCount = systemPrisma.user.count;
  const userGroupBy = systemPrisma.user.groupBy;
  const userFindMany = systemPrisma.user.findMany;
  const payFindMany = systemPrisma.subscriptionPayment.findMany;
  const auditFindMany = systemPrisma.subscriptionAuditLog.findMany;

  const observedPaymentWheres: unknown[] = [];
  const observedAuditWheres: unknown[] = [];

  Reflect.set(systemPrisma.organization, "count", async () => 1);
  Reflect.set(systemPrisma.organization, "aggregate", async () => ({
    _sum: { storageUsedBytes: BigInt(1000), storageLimitBytes: BigInt(100000) },
  }));
  Reflect.set(systemPrisma.user, "count", async () => 0);
  Reflect.set(systemPrisma.user, "groupBy", async () => []);
  Reflect.set(systemPrisma.user, "findMany", async () => []);
  Reflect.set(systemPrisma.organization, "findMany", async () => [
    {
      id: "company-a",
      name: "Alpha Co",
      phone: "9999999999",
      address: "",
      createdAt: new Date("2026-11-01T00:00:00.000Z"),
      isSuspended: false,
      subscriptionPlan: "team",
      subscriptionBillingPeriod: "yearly",
      subscriptionStartDate: new Date("2026-12-01T00:00:00.000Z"),
      subscriptionEndDate: new Date("2027-12-01T00:00:00.000Z"),
      subscriptionSource: "ADMIN_OVERRIDE",
      storageUsedBytes: BigInt(1000),
      storageLimitBytes: BigInt(100000),
    },
  ]);
  Reflect.set(systemPrisma.organization, "findUnique", async ({ where }: { where: { id: string } }) =>
    where.id === "company-a"
      ? {
          id: "company-a",
          name: "Alpha Co",
          phone: "9999999999",
          address: "",
          createdAt: new Date("2026-11-01T00:00:00.000Z"),
          isSuspended: false,
          subscriptionPlan: "team",
          subscriptionBillingPeriod: "yearly",
          subscriptionStartDate: new Date("2026-12-01T00:00:00.000Z"),
          subscriptionEndDate: new Date("2027-12-01T00:00:00.000Z"),
          subscriptionSource: "ADMIN_OVERRIDE",
          disabledModules: [],
        }
      : null
  );
  Reflect.set(systemPrisma.subscriptionPayment, "findMany", async (args: { where: unknown }) => {
    observedPaymentWheres.push(args.where);
    return [];
  });
  Reflect.set(systemPrisma.subscriptionAuditLog, "findMany", async (args: { where: unknown }) => {
    observedAuditWheres.push(args.where);
    return [];
  });

  t.after(() => {
    Reflect.set(systemPrisma.organization, "findMany", orgFindMany);
    Reflect.set(systemPrisma.organization, "findUnique", orgFindUnique);
    Reflect.set(systemPrisma.organization, "count", orgCount);
    Reflect.set(systemPrisma.organization, "aggregate", orgAgg);
    Reflect.set(systemPrisma.user, "count", userCount);
    Reflect.set(systemPrisma.user, "groupBy", userGroupBy);
    Reflect.set(systemPrisma.user, "findMany", userFindMany);
    Reflect.set(systemPrisma.subscriptionPayment, "findMany", payFindMany);
    Reflect.set(systemPrisma.subscriptionAuditLog, "findMany", auditFindMany);
  });

  const token = await signPlatformToken();
  const listRes = await listCompanies(
    new Request("http://localhost/api/platform-admin/companies", {
      headers: { cookie: `${PLATFORM_COOKIE}=${token}` },
    })
  );
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.equal(listData.companies[0].subscriptionPlan, "team");
  assert.equal(listData.companies[0].paymentStatus, "unpaid"); // Admin override without verified payment != Paid
  assert.equal(listData.companies[0].renewalStatus, "active");

  const detailRes = await getCompany(
    new Request("http://localhost/api/platform-admin/companies/company-a", {
      headers: { cookie: `${PLATFORM_COOKIE}=${token}` },
    }),
    { params: Promise.resolve({ id: "company-a" }) }
  );
  assert.equal(detailRes.status, 200);
  const detailData = await detailRes.json();
  assert.equal(detailData.billing.paymentStatus, "unpaid");
  assert.equal(detailData.billing.isAdminOverride, true);
  assert.deepEqual(observedPaymentWheres[1], { organizationId: "company-a" });
  assert.deepEqual(observedAuditWheres[0], { organizationId: "company-a" });
});

test("billing migration SQL is repeatable and preserves existing organizations and plans", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE "Organization" (
        "id" TEXT PRIMARY KEY,
        "name" TEXT NOT NULL,
        "subscriptionPlan" TEXT NOT NULL DEFAULT 'starter'
      );
      INSERT INTO "Organization" ("id", "name", "subscriptionPlan") VALUES ('org-1', 'Existing Co', 'plus');
    `);
    const sql = readFileSync("prisma/updates/20261219_subscription_billing.sql", "utf8");
    await db.exec(sql);
    await db.exec(sql); // Must be idempotent / repeatable

    const res = await db.query<{ id: string; subscriptionPlan: string; subscriptionSource: string }>(
      `SELECT "id", "subscriptionPlan", "subscriptionSource" FROM "Organization" WHERE "id" = 'org-1'`
    );
    assert.deepEqual(res.rows, [{ id: "org-1", subscriptionPlan: "plus", subscriptionSource: "DEFAULT" }]);
  } finally {
    await db.close();
  }
});
