import { z } from "zod";
import { checkoutReviewSchema } from "./attendance-review";
import { isLeadership, type OrgAccount } from "./organization";

export function attendanceDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

export function canReadTeamAttendance(user: OrgAccount): boolean {
  return isLeadership(user) || user.role === "SALES_MANAGER" ||
    user.orgRole === "GENERAL_MANAGER" || user.orgRole === "HR" || user.orgRole === "MANAGER";
}

export const attendanceActionSchema = z.object({
  action: z.enum(["CHECK_IN", "CHECK_OUT"]),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100000),
  review: checkoutReviewSchema.optional(),
}).strict().refine(input => input.action === "CHECK_OUT" || !input.review, "Work review is only available at checkout.");

export const attendanceMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a valid month (YYYY-MM).");
