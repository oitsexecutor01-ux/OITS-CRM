import { z } from "zod";

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a valid time.");
export const attendanceScheduleSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("FULL_TIME") }).strict(),
  z.object({ type: z.literal("PART_TIME"), start: clockTime, end: clockTime }).strict(),
]).refine(schedule => schedule.type === "FULL_TIME" || schedule.start < schedule.end, {
  path: ["end"], message: "Shift end must be after shift start on the same day.",
});

export type AttendanceSchedule = z.infer<typeof attendanceScheduleSchema>;
export type AttendanceShift = { shiftStart?: string | null; shiftEnd?: string | null };

export function attendanceShiftData(schedule?: AttendanceSchedule) {
  if (schedule?.type === "PART_TIME") return { shiftStart: schedule.start, shiftEnd: schedule.end };
  if (schedule?.type === "FULL_TIME") return { shiftStart: null, shiftEnd: null };
  return {};
}
