import { z } from "zod";

export const SALARY_TYPES = ["DAILY", "HOURLY", "MONTHLY"] as const;
export type SalaryType = (typeof SALARY_TYPES)[number];

export const SALARY_TYPE_LABELS: Record<SalaryType, string> = {
  DAILY: "Date-wise (Daily)",
  HOURLY: "Hour-wise (Hourly)",
  MONTHLY: "Monthly",
};

export interface SalaryProfile {
  userId: string;
  salaryType: SalaryType;
  baseAmount: number;
  workingDaysPerMonth: number;
  workingHoursPerDay: number;
  allowances: number;
  deductions: number;
  updatedAt: string;
}

export interface SalaryStore {
  profiles: Record<string, SalaryProfile>;
  resetAt: string | null;
  resetDate: string | null;
}

export interface MonthlyAttendanceSummary {
  presentDays: number;
  halfDays: number;
  approvedLeaveDays: number;
  totalWorkedMinutes: number;
}

export interface SalaryCalculationResult {
  earnedBase: number;
  absentDeduction: number;
  allowances: number;
  extraBonus: number;
  deductions: number;
  extraDeduction: number;
  netPay: number;
  payableDays: number;
  workedHours: number;
}

export const salaryProfileInputSchema = z.object({
  userId: z.string().trim().min(1),
  salaryType: z.enum(SALARY_TYPES).default("DAILY"),
  baseAmount: z.number().min(0).max(100_000_000),
  workingDaysPerMonth: z.number().int().min(1).max(31).default(26),
  workingHoursPerDay: z.number().min(1).max(24).default(8),
  allowances: z.number().min(0).max(100_000_000).default(0),
  deductions: z.number().min(0).max(100_000_000).default(0),
});

export function salaryProfilesNoteId(orgId: string): string {
  return `salary-profiles:${orgId}`;
}

export function parseSalaryStore(raw: string | null | undefined): SalaryStore {
  if (!raw) return { profiles: {}, resetAt: null, resetDate: null };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { profiles: {}, resetAt: null, resetDate: null };
    }
    if ("profiles" in parsed && parsed.profiles && typeof parsed.profiles === "object") {
      return {
        profiles: parsed.profiles as Record<string, SalaryProfile>,
        resetAt: typeof parsed.resetAt === "string" ? parsed.resetAt : null,
        resetDate: typeof parsed.resetDate === "string" ? parsed.resetDate : null,
      };
    }
    return {
      profiles: parsed as Record<string, SalaryProfile>,
      resetAt: null,
      resetDate: null,
    };
  } catch {
    return { profiles: {}, resetAt: null, resetDate: null };
  }
}

export function formatSalaryRate(profile?: SalaryProfile | null): string {
  if (!profile || profile.baseAmount <= 0) return "Not set";
  const amount = `₹${profile.baseAmount.toLocaleString("en-IN")}`;
  if (profile.salaryType === "DAILY") return `${amount} / day`;
  if (profile.salaryType === "HOURLY") return `${amount} / hr`;
  return `${amount} / mo`;
}

export function calculateStaffSalary(
  profile: Pick<SalaryProfile, "salaryType" | "baseAmount" | "workingDaysPerMonth" | "allowances" | "deductions">,
  attendance: MonthlyAttendanceSummary,
  adjustments?: { extraBonus?: number; extraDeduction?: number },
): SalaryCalculationResult {
  const payableDays = Math.max(0, attendance.presentDays + attendance.approvedLeaveDays + attendance.halfDays * 0.5);
  const workedHours = Math.round((attendance.totalWorkedMinutes / 60) * 10) / 10;
  const extraBonus = Math.max(0, adjustments?.extraBonus ?? 0);
  const extraDeduction = Math.max(0, adjustments?.extraDeduction ?? 0);

  let earnedBase = 0;
  let absentDeduction = 0;

  if (profile.salaryType === "MONTHLY") {
    const workingDays = Math.max(1, profile.workingDaysPerMonth || 26);
    const effectiveDays = Math.min(workingDays, payableDays);
    earnedBase = Math.round((profile.baseAmount / workingDays) * effectiveDays);
    absentDeduction = Math.max(0, Math.round(profile.baseAmount - earnedBase));
  } else if (profile.salaryType === "DAILY") {
    earnedBase = Math.round(profile.baseAmount * payableDays);
  } else {
    earnedBase = Math.round(profile.baseAmount * workedHours);
  }

  const netPay = Math.max(
    0,
    Math.round(earnedBase + profile.allowances + extraBonus - profile.deductions - extraDeduction),
  );

  return {
    earnedBase,
    absentDeduction,
    allowances: profile.allowances,
    extraBonus,
    deductions: profile.deductions,
    extraDeduction,
    netPay,
    payableDays,
    workedHours,
  };
}
