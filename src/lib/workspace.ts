import { z } from "zod";
export const STORAGE_LIMIT_BYTES = 100_000_000;
export const workspaceSignupSchema = z.object({
  name: z.string().trim().min(2).max(100), email: z.string().trim().email().max(254).transform(v => v.toLowerCase()),
  password: z.string().min(8).max(128), companyName: z.string().trim().min(2).max(160),
  roleTitle: z.string().trim().min(1).max(100).default("Owner"),
}).strict();
export function storageSummary(used: bigint, limit: bigint) {
  const usedBytes = Number(used), limitBytes = Number(limit);
  const percent = limitBytes > 0 ? Math.min(100, usedBytes / limitBytes * 100) : 100;
  return { usedBytes, limitBytes, percent, warning: percent >= 100 ? "FULL" : percent >= 95 ? "CRITICAL" : percent >= 80 ? "WARNING" : null };
}
