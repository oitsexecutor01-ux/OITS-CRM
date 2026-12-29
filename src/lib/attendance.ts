import { z } from "zod";
import type { AttendanceShift } from "./attendance-shift";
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
  earlyCheckoutReason: z.string().trim().min(1, "Please enter why you are leaving early.").max(1000).optional(),
}).strict()
  .refine(input => input.action === "CHECK_OUT" || !input.review, "Work review is only available at checkout.")
  .refine(input => input.action === "CHECK_OUT" || !input.earlyCheckoutReason, "Early checkout reason is only available at checkout.");

export const OFFICE_START_HOUR = 10;
export const OFFICE_START_MINUTE = 0;
export const OFFICE_END_HOUR = 19;
export const OFFICE_END_MINUTE = 0;

function istMinutesSinceMidnight(value: Date | string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(value));
  const hour = Number(parts.find(p => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find(p => p.type === "minute")?.value ?? 0);
  return hour * 60 + minute;
}

export function attendanceShiftTimes(shift?: AttendanceShift | null) {
  return {
    start: shift?.shiftStart ?? formatClock(OFFICE_START_HOUR, OFFICE_START_MINUTE),
    end: shift?.shiftEnd ?? formatClock(OFFICE_END_HOUR, OFFICE_END_MINUTE),
  };
}

function formatClock(hour: number, minute: number) {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function clockMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function lateMinutes(checkInAt: Date | string, shift?: AttendanceShift | null): number {
  return Math.max(0, istMinutesSinceMidnight(checkInAt) - clockMinutes(attendanceShiftTimes(shift).start));
}

export function isLateCheckIn(checkInAt: Date | string, shift?: AttendanceShift | null): boolean {
  return lateMinutes(checkInAt, shift) > 0;
}

export function earlyCheckoutMinutes(checkOutAt: Date | string, shift?: AttendanceShift | null): number {
  return Math.max(0, clockMinutes(attendanceShiftTimes(shift).end) - istMinutesSinceMidnight(checkOutAt));
}

export function isEarlyCheckOut(checkOutAt: Date | string, shift?: AttendanceShift | null): boolean {
  return earlyCheckoutMinutes(checkOutAt, shift) > 0;
}

export function earlyCheckoutNoteId(userId: string, date: string): string {
  return `attendance-early-checkout:${userId}:${date}`;
}

export function lateReasonNoteId(userId: string, date: string): string {
  return `attendance-late-reason:${userId}:${date}`;
}

export const lateReasonSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid work date."),
  reason: z.string().trim().min(1, "Please enter why you are late.").max(1000),
}).strict();

export const userGeofenceOverrideSchema = z.object({
  latitude: z.number().min(-90, "Latitude must be between -90 and 90.").max(90, "Latitude must be between -90 and 90."),
  longitude: z.number().min(-180, "Longitude must be between -180 and 180.").max(180, "Longitude must be between -180 and 180."),
  radiusMeters: z.number().int().min(10, "Radius must be at least 10 meters.").max(50000, "Radius cannot exceed 50,000 meters."),
}).strict();

export type UserGeofenceOverride = z.infer<typeof userGeofenceOverrideSchema>;

export const officeGeofenceSchema = z.object({
  enabled: z.boolean(),
  latitude: z.number().min(-90, "Latitude must be between -90 and 90.").max(90, "Latitude must be between -90 and 90."),
  longitude: z.number().min(-180, "Longitude must be between -180 and 180.").max(180, "Longitude must be between -180 and 180."),
  radiusMeters: z.number().int().min(10, "Radius must be at least 10 meters.").max(50000, "Radius cannot exceed 50,000 meters."),
  exemptUserIds: z.array(z.string().min(1)).max(500).default([]),
  userLocations: z.record(z.string(), userGeofenceOverrideSchema).default({}),
}).strict();

export type OfficeGeofence = z.infer<typeof officeGeofenceSchema>;

export function resolveUserGeofence(userId: string, geofence: OfficeGeofence | null) {
  if (!geofence) return null;
  if (geofence.exemptUserIds.includes(userId)) return { mode: "exempt" as const };
  const custom = geofence.userLocations[userId];
  if (custom) return { mode: "custom" as const, ...custom };
  if (geofence.enabled) {
    return {
      mode: "office" as const,
      latitude: geofence.latitude,
      longitude: geofence.longitude,
      radiusMeters: geofence.radiusMeters,
    };
  }
  return null;
}

export function officeGeofenceNoteId(organizationId?: string | null): string {
  return `attendance-office-geofence:${organizationId || "legacy-sivan-films"}`;
}

export function parseOfficeGeofence(raw?: string | null): OfficeGeofence | null {
  if (!raw) return null;
  try {
    const parsed = officeGeofenceSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function isWithinOfficeGeofence(latitude: number, longitude: number, geofence: OfficeGeofence) {
  const dist = distanceMeters(latitude, longitude, geofence.latitude, geofence.longitude);
  return { allowed: dist <= geofence.radiusMeters, distanceMeters: dist };
}

export const attendanceMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Choose a valid month (YYYY-MM).");
