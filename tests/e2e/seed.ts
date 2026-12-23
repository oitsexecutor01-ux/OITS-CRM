import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { normalizeCompanyName } from "../../src/lib/validators";

const dbUrl = process.env.DATABASE_URL || "";
const parsed = (() => {
  try {
    return new URL(dbUrl);
  } catch {
    throw new Error("SAFETY ABORT: DATABASE_URL is missing or invalid.");
  }
})();

if (
  parsed.hostname !== "127.0.0.1" ||
  parsed.pathname !== "/crm_main_test" ||
  dbUrl.includes("neon.tech")
) {
  throw new Error(
    `SAFETY ABORT: E2E seed refuses to run against ${parsed.host}${parsed.pathname}. Expected 127.0.0.1/crm_main_test.`
  );
}

const prisma = new PrismaClient({ datasourceUrl: dbUrl });
export const TEST_PASSWORD = process.env.E2E_PASSWORD || "TestPass@12345";

async function main() {
  const passwordHash = await bcrypt.hash(TEST_PASSWORD, 10);

  const orgAlpha = await prisma.organization.upsert({
    where: { id: "org-alpha-test" },
    update: { name: "Alpha Test Org", subscriptionPlan: "team", isSuspended: false },
    create: {
      id: "org-alpha-test",
      name: "Alpha Test Org",
      subscriptionPlan: "team",
      storageLimitBytes: BigInt(500_000_000),
      enabledFeatures: [],
    },
  });

  const orgBeta = await prisma.organization.upsert({
    where: { id: "org-beta-test" },
    update: { name: "Beta Test Org", subscriptionPlan: "starter", isSuspended: false },
    create: {
      id: "org-beta-test",
      name: "Beta Test Org",
      subscriptionPlan: "starter",
      storageLimitBytes: BigInt(100_000_000),
      enabledFeatures: [],
    },
  });

  const founderAlpha = await prisma.user.upsert({
    where: { email: "founder@alpha.test" },
    update: { passwordHash, isActive: true, organizationId: orgAlpha.id },
    create: {
      id: "user-alpha-founder",
      organizationId: orgAlpha.id,
      name: "Alpha Founder",
      email: "founder@alpha.test",
      passwordHash,
      role: "FOUNDER_ADMIN",
      orgRole: "FOUNDER",
      isOwner: true,
      manageTeam: true,
      isActive: true,
    },
  });

  const managerAlpha = await prisma.user.upsert({
    where: { email: "manager@alpha.test" },
    update: { passwordHash, isActive: true, organizationId: orgAlpha.id, reportsToId: founderAlpha.id },
    create: {
      id: "user-alpha-manager",
      organizationId: orgAlpha.id,
      name: "Alpha Manager",
      email: "manager@alpha.test",
      passwordHash,
      role: "SALES_MANAGER",
      orgRole: "MANAGER",
      department: "MARKETING",
      reportsToId: founderAlpha.id,
      manageTeam: true,
      isActive: true,
    },
  });

  await prisma.user.upsert({
    where: { email: "exec1@alpha.test" },
    update: { passwordHash, isActive: true, organizationId: orgAlpha.id, reportsToId: managerAlpha.id },
    create: {
      id: "user-alpha-exec1",
      organizationId: orgAlpha.id,
      name: "Alpha Exec One",
      email: "exec1@alpha.test",
      passwordHash,
      role: "SALES_STAFF",
      orgRole: "EXECUTIVE",
      department: "MARKETING",
      reportsToId: managerAlpha.id,
      isActive: true,
    },
  });

  await prisma.user.upsert({
    where: { email: "exec2@alpha.test" },
    update: { passwordHash, isActive: true, organizationId: orgAlpha.id, reportsToId: managerAlpha.id },
    create: {
      id: "user-alpha-exec2",
      organizationId: orgAlpha.id,
      name: "Alpha Exec Two",
      email: "exec2@alpha.test",
      passwordHash,
      role: "SALES_STAFF",
      orgRole: "EXECUTIVE",
      department: "MARKETING",
      reportsToId: managerAlpha.id,
      isActive: true,
    },
  });

  await prisma.user.upsert({
    where: { email: "founder@beta.test" },
    update: { passwordHash, isActive: true, organizationId: orgBeta.id },
    create: {
      id: "user-beta-founder",
      organizationId: orgBeta.id,
      name: "Beta Founder",
      email: "founder@beta.test",
      passwordHash,
      role: "FOUNDER_ADMIN",
      orgRole: "FOUNDER",
      isOwner: true,
      manageTeam: true,
      isActive: true,
    },
  });

  await prisma.company.upsert({
    where: { id: "company-alpha-1" },
    update: {},
    create: {
      id: "company-alpha-1",
      organizationId: orgAlpha.id,
      name: "Alpha Synthetic Corp",
      normalizedName: normalizeCompanyName("Alpha Synthetic Corp"),
      assignedStaffId: "user-alpha-exec1",
    },
  });

  await prisma.company.upsert({
    where: { id: "company-beta-1" },
    update: {},
    create: {
      id: "company-beta-1",
      organizationId: orgBeta.id,
      name: "Beta Secret Corp",
      normalizedName: normalizeCompanyName("Beta Secret Corp"),
      assignedStaffId: "user-beta-founder",
    },
  });

  console.log("Seeded isolated crm_main_test database successfully.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
