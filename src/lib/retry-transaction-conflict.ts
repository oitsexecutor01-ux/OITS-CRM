import { Prisma } from "@prisma/client";

// P2034 confirms that the transaction was rolled back. Re-run the complete
// transaction so ownership and existing promotion links are read afresh.
// Never retry ambiguous connection/commit failures or business validation errors.
export async function retryTransactionConflict<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (attempt >= 2 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") throw error;
      await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
}
