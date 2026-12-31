import { prisma } from "@/lib/prisma";
import { parseSalaryStore, salaryProfilesNoteId, type SalaryStore } from "@/lib/salary";

export async function loadOrgSalaryStore(orgId: string): Promise<SalaryStore> {
  const note = await prisma.personalNote.findUnique({
    where: { id: salaryProfilesNoteId(orgId) },
    select: { content: true },
  });
  return parseSalaryStore(note?.content);
}
