import { prisma } from "@/lib/prisma";
import {
  attendancePoliciesNoteId,
  parseAttendancePolicies,
  type AttendancePolicy,
} from "@/lib/attendance-policy";

export async function loadOrgAttendancePolicies(orgId: string): Promise<Record<string, AttendancePolicy>> {
  const note = await prisma.personalNote.findUnique({
    where: { id: attendancePoliciesNoteId(orgId) },
    select: { content: true },
  });
  return parseAttendancePolicies(note?.content);
}
