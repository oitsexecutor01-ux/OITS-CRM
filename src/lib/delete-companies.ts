import { NextResponse } from "next/server";
import { prisma } from "./prisma";
import { crmReadScopes } from "./org-access";
import { canManageAllWork, type WorkUser } from "./work-permissions";

export async function deleteCompanies(user: WorkUser, ids: string[]) {
  const scope = await crmReadScopes(user);
  // Other modules depend on the company foreign key and cascading deletes would erase their records.
  const { count } = await prisma.company.updateMany({
    data: { directoryRemovedAt: new Date() },
    where: {
      id: { in: ids },
      AND: [scope.company],
      ...(!canManageAllWork(user) && {
        OR: [
          { assignedStaffId: user.id },
          { assignedStaffId: null, sheetOwnerId: user.id },
        ],
      }),
      directoryRemovedAt: null,
    },
  });
  if (!count) return NextResponse.json({
    error: "No companies removed. They may already be removed or your access has changed.",
  }, { status: 409 });
  return NextResponse.json({ success: true, count });
}
