import { z } from "zod";
import type { UserRole } from "@prisma/client";

export function attendanceDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
}

export function canReadTeamAttendance(role: UserRole): boolean {
  return role === "FOUNDER_ADMIN" || role === "SALES_MANAGER";
}

export const attendanceActionSchema = z.object({
  action: z.enum(["CHECK_IN", "CHECK_OUT"]),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100000),
}).strict();

export const attendanceMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a valid month (YYYY-MM).");
