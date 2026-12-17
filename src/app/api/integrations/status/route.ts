import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { getIntegrationConfigStatus } from "@/lib/integrations";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("integrations:read");
  if (errorResponse) return errorResponse;
  if (user.organizationId !== "legacy-sivan-films") return NextResponse.json({ error: "Company-specific integration setup is required." }, { status: 403 });

  try {
    const search = new URL(request.url).searchParams.get("search")?.trim() || "";
    const term = { contains: search, mode: "insensitive" as const };
    const scope = await crmReadScopes(user);
    const config = getIntegrationConfigStatus();
    const [logs, whatsappMessages, aiCalls, liveWhatsApp] = await Promise.all([
      scope.ownerIds ? Promise.resolve([]) : prisma.integrationLog.findMany({
        where: search ? { OR: ["provider", "eventType", "externalId", "status", "message"].map(field => ({ [field]: term })) } : {},
        orderBy: { createdAt: "desc" },
        take: 40,
      }),
      prisma.whatsAppMessage.findMany({
        where: { sentById: scope.ownerIds, OR: [{ companyId: null }, { company: scope.sheetCompany }],
          ...(search ? { AND: [{ OR: [{ toPhone: term }, { templateName: term }, { body: term }, { company: { name: term } }] }] } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          company: { select: { id: true, name: true } },
          contact: { select: { id: true, name: true } },
          sentBy: { select: { name: true } },
        },
      }),
      prisma.aiCallRecord.findMany({
        where: { initiatedById: scope.ownerIds, OR: [{ companyId: null }, { company: scope.sheetCompany }],
          ...(search ? { AND: [{ OR: [{ phone: term }, { provider: term }, { summary: term }, { outcome: term }, { company: { name: term } }] }] } : {}),
        },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          company: { select: { id: true, name: true } },
          contact: { select: { id: true, name: true } },
          initiatedBy: { select: { name: true } },
        },
      }),
      prisma.whatsAppConnection.count({
        where: { organizationId: user.organizationId, provider: "META_CLOUD", connectionState: "CONNECTED" },
      }),
    ]);

    return NextResponse.json({
      config: { ...config, whatsapp: { ...config.whatsapp, configured: liveWhatsApp > 0, mode: liveWhatsApp ? "LIVE" : "SANDBOX" } },
      logs,
      whatsappMessages,
      aiCalls,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
