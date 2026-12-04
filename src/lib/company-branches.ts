import type { Prisma } from "@prisma/client";

export function normalizeBranchName(name: string) {
  return name.trim().normalize("NFKC").replace(/\s+/g, " ").toLowerCase();
}

// The caller must authorize company access before resolving a branch.
export async function resolveContactBranch(tx: Prisma.TransactionClient, companyId: string, input: { branchName?: string | null; branchCity?: string | null; branchAddress?: string | null }) {
  if (input.branchName === undefined) return undefined;
  const name = input.branchName?.trim();
  if (!name) return null;
  const location = {
    ...(input.branchCity !== undefined ? { city: input.branchCity || null } : {}),
    ...(input.branchAddress !== undefined ? { address: input.branchAddress || null } : {}),
  };
  const branch = await tx.companyBranch.upsert({
    where: { companyId_normalizedName: { companyId, normalizedName: normalizeBranchName(name) } },
    create: { companyId, name, normalizedName: normalizeBranchName(name), ...location },
    update: { name, ...location },
  });
  return branch.id;
}
