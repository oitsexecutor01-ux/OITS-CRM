import { systemPrisma } from "./prisma";

export async function organizationAllowsAccess(organizationId: string): Promise<boolean> {
  const organization = await systemPrisma.organization.findUnique({
    where: { id: organizationId }, select: { isSuspended: true },
  });
  return Boolean(organization && !organization.isSuspended);
}
