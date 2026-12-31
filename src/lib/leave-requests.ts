import { z } from "zod";

export const LEAVE_TYPES = ["CASUAL", "SICK", "HALF_DAY", "HOUR_LEAVE", "PERMISSION"] as const;
export const SELECTABLE_LEAVE_TYPES = ["CASUAL", "SICK", "HALF_DAY", "HOUR_LEAVE"] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export const LEAVE_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type LeaveStatus = (typeof LEAVE_STATUSES)[number];

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  CASUAL: "Casual Leave",
  SICK: "Sick Leave",
  HALF_DAY: "Half-Day Leave",
  HOUR_LEAVE: "Hourly Leave",
  PERMISSION: "Hourly Leave",
};

export interface LeaveRequestRecord {
  id: string;
  organizationId: string;
  userId: string;
  userName: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  reason: string;
  status: LeaveStatus;
  reviewedById: string | null;
  reviewedByName: string | null;
  reviewNote: string;
  reviewedAt: string | null;
  createdAt: string;
}

const dateStrSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format.");
const timeStrSchema = z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM time format.");

export const createLeaveRequestSchema = z
  .object({
    leaveType: z.enum(LEAVE_TYPES).default("CASUAL"),
    startDate: dateStrSchema,
    endDate: dateStrSchema,
    startTime: timeStrSchema.optional().nullable(),
    endTime: timeStrSchema.optional().nullable(),
    reason: z.string().trim().min(3, "Enter a reason for your leave request.").max(500),
  })
  .refine((data) => data.startDate <= data.endDate, {
    message: "End date must be on or after the start date.",
    path: ["endDate"],
  })
  .refine((data) => data.leaveType !== "HOUR_LEAVE" || (Boolean(data.startTime) && Boolean(data.endTime)), {
    message: "Select both start time and end time for Hourly Leave.",
    path: ["startTime"],
  })
  .refine((data) => data.leaveType !== "HOUR_LEAVE" || !data.startTime || !data.endTime || data.startTime < data.endTime, {
    message: "End time must be after start time.",
    path: ["endTime"],
  });

export const reviewLeaveRequestSchema = z.object({
  id: z.string().trim().min(1),
  status: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().trim().max(300).default(""),
});

export function leaveRequestsNoteId(orgId: string): string {
  return `leave-requests:${orgId}`;
}

export function parseLeaveRequests(raw: string | null | undefined): LeaveRequestRecord[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LeaveRequestRecord[]) : [];
  } catch {
    return [];
  }
}

export function serializeLeaveRequests(items: LeaveRequestRecord[]): string {
  return JSON.stringify(items);
}

export function isUserOnLeaveOnDate(
  requests: ReadonlyArray<LeaveRequestRecord>,
  userId: string,
  dateStr: string,
): LeaveRequestRecord | undefined {
  return requests.find(
    (req) =>
      req.userId === userId &&
      req.status === "APPROVED" &&
      req.startDate <= dateStr &&
      req.endDate >= dateStr,
  );
}

export function getLeaveUserIdsForDate(
  requests: ReadonlyArray<LeaveRequestRecord>,
  dateStr: string,
): Set<string> {
  const ids = new Set<string>();
  for (const req of requests) {
    if (req.status === "APPROVED" && req.startDate <= dateStr && req.endDate >= dateStr) {
      ids.add(req.userId);
    }
  }
  return ids;
}

export function hasOverlappingLeave(
  requests: ReadonlyArray<LeaveRequestRecord>,
  userId: string,
  startDate: string,
  endDate: string,
): boolean {
  return requests.some(
    (req) =>
      req.userId === userId &&
      req.status !== "REJECTED" &&
      req.startDate <= endDate &&
      req.endDate >= startDate,
  );
}
