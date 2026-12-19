import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-helpers";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const [User, DataRecord, Campaign, Lead, Enquiry, Client, FollowUp, StaffTask] = await Promise.all([
      prisma.user.count({ where: { archivedAt: null } }),
      prisma.dataRecord.count(),
      prisma.campaign.count({ where: { status: { in: ["PLANNED", "IN_PROGRESS"] } } }),
      prisma.lead.count({ where: { status: { notIn: ["CONVERTED", "UNQUALIFIED"] } } }),
      prisma.enquiry.count({ where: { stage: { notIn: ["WON", "LOST", "REPEAT"] } } }),
      prisma.client.count(),
      prisma.followUp.count({ where: { status: { in: ["PENDING", "SNOOZED"] } } }),
      prisma.staffTask.count({ where: { status: { not: "COMPLETED" } } }),
    ]);

    return NextResponse.json(
      {
        plan: user.organization?.subscriptionPlan ?? "starter",
        usage: { User, DataRecord, Campaign, Lead, Enquiry, Client, FollowUp, StaffTask },
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
