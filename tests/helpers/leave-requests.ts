import assert from "node:assert/strict";
import { attendanceDate } from "../../src/lib/attendance";
import { leaveRequestsNoteId, serializeLeaveRequests, type LeaveRequestRecord } from "../../src/lib/leave-requests";

/** Stand-in for prisma.personalNote.findUnique: serves one company's leave requests, all approved for today. */
export function leaveNoteReader(organizationId: string | undefined, onLeaveUserIds: string[] = []) {
  const today = attendanceDate();
  const requests: LeaveRequestRecord[] = onLeaveUserIds.map(userId => ({
    id: `leave-${userId}`, organizationId: String(organizationId), userId, userName: userId, leaveType: "CASUAL",
    startDate: today, endDate: today, reason: "Test leave", status: "APPROVED", reviewedById: null,
    reviewedByName: null, reviewNote: "", reviewedAt: null, createdAt: new Date().toISOString(),
  }));
  return async ({ where }: { where: { id: string } }) => {
    assert.equal(where.id, leaveRequestsNoteId(String(organizationId)), "Leave lookups must stay inside the signed-in company");
    return { content: serializeLeaveRequests(requests) };
  };
}
