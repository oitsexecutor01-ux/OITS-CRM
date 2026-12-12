import { getIstDateKey } from "./timezone";
import type { OrgRole, UserRole } from "@prisma/client";

export type CalendarPerson = { name: string; role: UserRole; orgRole: OrgRole | null };
export type CalendarEvent = {
  expectedClosingDate?: string | null;
  followUpType?: string; purpose?: string; purposeOther?: string | null;
  id: string; kind: "followUp" | "task" | "personal" | "log"; title: string;
  date: string; startsAt: string | null; endsAt?: string; status: string;
  description: string | null; context: string | null; location?: string | null;
  workflowStep?: string | null; workflowRecordId?: string | null; workflowOriginStep?: string | null;
  version?: string; contactName?: string | null; assignedToId?: string;
  canManage?: boolean; reassignMembers?: { id: string; name: string }[];
  assignedTo: CalendarPerson; createdBy: CalendarPerson; hasDueDate?: boolean;
};
export const CALENDAR_TYPES = {
  log: { label: "Daily logs", singular: "Daily log", style: "border-violet-200 bg-violet-50 text-violet-800", dot: "bg-violet-500" },
  personal: { label: "Team events", singular: "Calendar event", style: "border-emerald-200 bg-emerald-50 text-emerald-800", dot: "bg-emerald-500" },
  followUp: { label: "Follow-ups", singular: "Follow-up", style: "border-blue-200 bg-blue-50 text-blue-800", dot: "bg-blue-500" },
  task: { label: "Staff tasks", singular: "Staff task", style: "border-red-200 bg-red-50 text-red-800", dot: "bg-red-500" },
} as const;

export function calendarMonthRange(month: string) {
  const [year, number] = month.split("-").map(Number);
  const next = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
  return { first: `${month}-01`, next, start: new Date(`${month}-01T00:00:00+05:30`), end: new Date(`${next}T00:00:00+05:30`) };
}
export function monthDays(month: string): (string | null)[] {
  const { first, next } = calendarMonthRange(month);
  const start = new Date(`${first}T00:00:00Z`);
  const count = new Date(`${next}T00:00:00Z`).getTime() - start.getTime();
  const days: (string | null)[] = Array(start.getUTCDay()).fill(null);
  for (let day = 1; day <= count / 86400000; day++) days.push(`${month}-${String(day).padStart(2, "0")}`);
  while (days.length % 7) days.push(null);
  return days;
}
export function shiftMonth(month: string, offset: number) {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
}
export function eventDay(value: Date) { return getIstDateKey(value); }

export function countCalendarDates(dates: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const date of dates) counts[date] = (counts[date] ?? 0) + 1;
  return counts;
}

export type WorkCalendarStatus = "completed" | "progress" | "next" | "blocked";
export type WorkCalendarCounts = Record<string, Partial<Record<WorkCalendarStatus, number>>>;

export function countCalendarStatuses(rows: { date: string; status: string }[]): WorkCalendarCounts {
  const counts: WorkCalendarCounts = {};
  for (const row of rows) {
    const status: WorkCalendarStatus = row.status === "COMPLETED" ? "completed" : row.status === "IN_PROGRESS" ? "progress" : ["BLOCKED", "CHANGES_REQUESTED"].includes(row.status) ? "blocked" : "next";
    const day = counts[row.date] ??= {};
    day[status] = (day[status] ?? 0) + 1;
  }
  return counts;
}
