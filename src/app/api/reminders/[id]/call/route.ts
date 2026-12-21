import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { withOrganization } from "@/lib/tenant-context";
import { handleApiError } from "@/lib/api-helpers";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth("reminders:read");
  if (errorResponse) return errorResponse;
  try {
    const { id } = await params;
    const reminder = await withOrganization(user.organizationId, () => prisma.reminder.findFirst({ where: { id, userId: user.id, targetType: "CUSTOM" }, select: { title: true, companyName: true, callPhone: true } }));
    if (!reminder?.callPhone) return Response.json({ error: "Reminder not found." }, { status: 404 });
    return Response.json(reminder, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleApiError(error); }
}
