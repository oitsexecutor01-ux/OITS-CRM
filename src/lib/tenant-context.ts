import { AsyncLocalStorage } from "node:async_hooks";

// Only trusted workers/authentication may opt out of request isolation.
const tenantContext = new AsyncLocalStorage<{ organizationId: string | null }>();
export const currentTenantContext = () => tenantContext.getStore();
export function withOrganization<T>(organizationId: string, work: () => T): T {
  if (!organizationId) throw new Error("Organization is required.");
  return tenantContext.run({ organizationId }, work);
}
export function withSystemAccess<T>(work: () => T): T {
  return tenantContext.run({ organizationId: null }, work);
}
