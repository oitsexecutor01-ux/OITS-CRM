import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { getIntegrationConfigStatus } from "@/lib/integrations";
import { handleApiError } from "@/lib/api-helpers";

export async function GET() {
  const { user, errorResponse } = await requireAuth("integrations:read");
  if (errorResponse) return errorResponse;

  try {
    const scope = await crmReadScopes(user);
    const config = getIntegrationConfigStatus();
    const [logs, whatsappMessages, aiCalls] = await Promise.all([
      scope.ownerIds ? Promise.resolve([]) : prisma.integrationLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.whatsAppMessage.findMany({
        where: { sentById: scope.ownerIds, OR: [{ companyId: null }, { company: scope.sheetCompany }] },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          company: { select: { id: true, name: true } },
          contact: { select: { id: true, name: true } },
          sentBy: { select: { name: true } },
        },
      }),
      prisma.aiCallRecord.findMany({
        where: { initiatedById: scope.ownerIds, OR: [{ companyId: null }, { company: scope.sheetCompany }] },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          company: { select: { id: true, name: true } },
          contact: { select: { id: true, name: true } },
          initiatedBy: { select: { name: true } },
        },
      }),
    ]);

    return NextResponse.json({
      config,
      logs,
      whatsappMessages,
      aiCalls,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
