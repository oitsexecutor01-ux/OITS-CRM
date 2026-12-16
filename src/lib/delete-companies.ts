import { NextResponse } from "next/server";
import { prisma } from "./prisma";
import { crmReadScopes } from "./org-access";
import { canManageAllWork, type WorkUser } from "./work-permissions";

export async function deleteCompanies(user: WorkUser, ids: string[]) {
  const scope = await crmReadScopes(user);
  // Apply ownership and dependency guards at deletion time, even for stale lists.
  const { count } = await prisma.company.deleteMany({
    where: {
      id: { in: ids },
      AND: [scope.company],
      ...(!canManageAllWork(user) && {
        OR: [
          { assignedStaffId: user.id },
          { assignedStaffId: null, sheetOwnerId: user.id },
        ],
      }),
      dataRecords: { none: {} },
      leads: { none: {} },
      client: null,
      enquiries: { none: {} },
      activities: { none: {} },
      followUps: { none: {} },
      appointments: { none: {} },
      quotations: { none: {} },
      receipts: { none: {} },
      handoffs: { none: {} },
    },
  });
  if (!count) return NextResponse.json({
    error: "No companies deleted. Check linked Data, leads, clients, other work or your access.",
  }, { status: 409 });
  return NextResponse.json({ success: true, count });
}
