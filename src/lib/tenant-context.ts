import { AsyncLocalStorage } from "node:async_hooks";

// Only trusted workers/authentication may opt out of request isolation.
type TenantContext = { organizationId: string | null };
const globalContext = globalThis as unknown as { crmTenantContext?: AsyncLocalStorage<TenantContext> };
// Next's route bundles and Fast Refresh can load this module more than once.
// Every client/route must share one store, including trusted login lookups.
const tenantContext = globalContext.crmTenantContext ?? new AsyncLocalStorage<TenantContext>();
globalContext.crmTenantContext = tenantContext;
export const currentTenantContext = () => tenantContext.getStore();

function runInContext<T>(context: TenantContext, work: () => T): T {
  return tenantContext.run(context, () => {
    const result = work();
    if (result !== null && (typeof result === "object" || typeof result === "function") &&
        "then" in result && typeof result.then === "function") {
      // PrismaPromise is lazy. Start it before leaving the context; awaiting
      // the returned thenable outside run() would otherwise lose the scope.
      const pending = result as PromiseLike<unknown>;
      return new Promise((resolve, reject) => { pending.then(resolve, reject); }) as T;
    }
    return result;
  });
}
export function withOrganization<T>(organizationId: string, work: () => T): T {
  if (!organizationId) throw new Error("Organization is required.");
  return runInContext({ organizationId }, work);
}
export function withSystemAccess<T>(work: () => T): T {
  return runInContext({ organizationId: null }, work);
}
