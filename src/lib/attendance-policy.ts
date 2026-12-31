import { z } from "zod";
import type { LeaveRequestRecord } from "@/lib/leave-requests";

export const POLICY_MODES = ["FLEXIBLE", "CORPORATE"] as const;
export type PolicyMode = (typeof POLICY_MODES)[number];

export const POLICY_MODE_LABELS: Record<PolicyMode, string> = {
  FLEXIBLE: "Standard (Flexible)",
  CORPORATE: "Strict (Corporate)",
};

export interface AttendancePolicy {
  userId: string;
  mode: PolicyMode;
  startTime: string; // HH:MM IST
  endTime: string;   // HH:MM IST
  targetHours: number;
  minHours: number;  // Used in FLEXIBLE mode
  updatedAt: string;
}

export const attendancePolicyInputSchema = z.object({
  userId: z.string().trim().min(1),
  mode: z.enum(POLICY_MODES).default("FLEXIBLE"),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM format.").default("09:30"),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM format.").default("18:30"),
  targetHours: z.number().min(1).max(24).default(10),
  minHours: z.number().min(1).max(24).default(9),
});

export function attendancePoliciesNoteId(orgId: string): string {
  return `attendance-policies:${orgId}`;
}

export function parseAttendancePolicies(raw: string | null | undefined): Record<string, AttendancePolicy> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, AttendancePolicy>)
      : {};
  } catch {
    return {};
  }
}

export function formatMinutesHm(minutes: number): string {
  const abs = Math.max(0, Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

function parseTimeMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export type DayPolicyStatus = "TARGET_MET" | "GRACE_MET" | "COVERED_BY_LEAVE" | "DEFICIT" | "IN_PROGRESS";

export interface DailyPolicyEvaluation {
  workDate: string;
  workedMinutes: number;
  leaveCreditMinutes: number;
  deltaMinutes: number; // positive = overtime, negative = shortfall
  status: DayPolicyStatus;
}

export interface PolicyEvaluationSummary {
  pendingDeficitMinutes: number; // Time Bank balance owed (for CORPORATE)
  totalOvertimeMinutes: number;
  byDate: Record<string, DailyPolicyEvaluation>;
}

export function evaluateAttendancePolicy(
  policy: Pick<AttendancePolicy, "mode" | "targetHours" | "minHours">,
  records: ReadonlyArray<{ workDate: string; checkInAt: string | Date; checkOutAt: string | Date | null }>,
  approvedLeaves: ReadonlyArray<LeaveRequestRecord>,
): PolicyEvaluationSummary {
  const targetMinutes = Math.round(policy.targetHours * 60);
  const minMinutes = policy.mode === "CORPORATE"
    ? targetMinutes
    : Math.round(Math.min(policy.targetHours, policy.minHours) * 60);

  const sorted = [...records].sort((a, b) => a.workDate.localeCompare(b.workDate));
  const byDate: Record<string, DailyPolicyEvaluation> = {};
  let timeBankBalance = 0; // negative = pending deficit owed; positive = surplus
  let totalOvertimeMinutes = 0;

  for (const rec of sorted) {
    if (!rec.checkOutAt) {
      byDate[rec.workDate] = {
        workDate: rec.workDate,
        workedMinutes: 0,
        leaveCreditMinutes: 0,
        deltaMinutes: 0,
        status: "IN_PROGRESS",
      };
      continue;
    }

    const inMs = rec.checkInAt instanceof Date ? rec.checkInAt.getTime() : Date.parse(rec.checkInAt);
    const outMs = rec.checkOutAt instanceof Date ? rec.checkOutAt.getTime() : Date.parse(rec.checkOutAt);
    const workedMinutes = Math.max(0, Math.floor((outMs - inMs) / 60000));

    let leaveCreditMinutes = 0;
    for (const leave of approvedLeaves) {
      if (leave.status !== "APPROVED") continue;
      if (leave.startDate > rec.workDate || leave.endDate < rec.workDate) continue;
      if (leave.leaveType === "HOUR_LEAVE" && leave.startTime && leave.endTime) {
        leaveCreditMinutes += Math.max(0, parseTimeMinutes(leave.endTime) - parseTimeMinutes(leave.startTime));
      } else if (leave.leaveType === "HALF_DAY") {
        leaveCreditMinutes += Math.round(targetMinutes / 2);
      } else {
        leaveCreditMinutes += targetMinutes;
      }
    }

    const effectiveMinutes = workedMinutes + leaveCreditMinutes;

    if (policy.mode === "FLEXIBLE") {
      const status: DayPolicyStatus = workedMinutes >= targetMinutes
        ? "TARGET_MET"
        : effectiveMinutes >= minMinutes
          ? leaveCreditMinutes > 0 && workedMinutes < minMinutes
            ? "COVERED_BY_LEAVE"
            : "GRACE_MET"
          : "DEFICIT";
      const deltaMinutes = effectiveMinutes - minMinutes;
      if (workedMinutes > targetMinutes) totalOvertimeMinutes += workedMinutes - targetMinutes;
      byDate[rec.workDate] = { workDate: rec.workDate, workedMinutes, leaveCreditMinutes, deltaMinutes, status };
    } else {
      // CORPORATE (Strict) with Time Bank:
      // Any shortfall below targetMinutes adds to pending deficit; extra hours above targetMinutes pay it down.
      const deltaMinutes = effectiveMinutes - targetMinutes;
      timeBankBalance += deltaMinutes;
      if (deltaMinutes > 0) totalOvertimeMinutes += deltaMinutes;
      const status: DayPolicyStatus = workedMinutes >= targetMinutes
        ? "TARGET_MET"
        : effectiveMinutes >= targetMinutes
          ? "COVERED_BY_LEAVE"
          : "DEFICIT";
      byDate[rec.workDate] = { workDate: rec.workDate, workedMinutes, leaveCreditMinutes, deltaMinutes, status };
    }
  }

  return {
    pendingDeficitMinutes: policy.mode === "CORPORATE" ? Math.max(0, -timeBankBalance) : 0,
    totalOvertimeMinutes,
    byDate,
  };
}
