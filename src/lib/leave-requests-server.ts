import { attendanceDate } from "@/lib/attendance";
import {
  leaveRequestsNoteId,
  parseLeaveRequests,
  getLeaveUserIdsForDate,
  type LeaveRequestRecord,
} from "@/lib/leave-requests";
import { prisma } from "@/lib/prisma";

export async function loadOrgLeaveRequests(orgId: string): Promise<LeaveRequestRecord[]> {
  const note = await prisma.personalNote.findUnique({
    where: { id: leaveRequestsNoteId(orgId) },
    select: { content: true },
  });
  return parseLeaveRequests(note?.content);
}

export async function getOnLeaveUserIds(
  orgId: string,
  dateStr: string = attendanceDate(),
): Promise<Set<string>> {
  const requests = await loadOrgLeaveRequests(orgId);
  return getLeaveUserIdsForDate(requests, dateStr);
}
