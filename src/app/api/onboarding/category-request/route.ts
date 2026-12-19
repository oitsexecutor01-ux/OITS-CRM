import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { systemPrisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-helpers";
import { isLeadership } from "@/lib/organization";

const requestSchema = z.object({
  requestedCategory: z.string().trim().min(1, "Choose the category you want to switch to.").max(120),
  reason: z.string().trim().max(500).default(""),
});

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!user.isOwner && !isLeadership(user)) {
    return NextResponse.json({ error: "Company administrators only." }, { status: 403 });
  }
  try {
    const [org, requests] = await Promise.all([
      systemPrisma.organization.findUniqueOrThrow({
        where: { id: user.organizationId },
        select: { businessCategory: true, customBusinessCategory: true, categoryChangeApproved: true },
      }),
      systemPrisma.categoryChangeRequest.findMany({
        where: { organizationId: user.organizationId },
        orderBy: [{ createdAt: "desc" }],
        take: 10,
      }),
    ]);
    return NextResponse.json(
      {
        currentCategory: org.customBusinessCategory || org.businessCategory,
        categoryChangeApproved: org.categoryChangeApproved,
        requests,
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!user.isOwner && !isLeadership(user)) {
    return NextResponse.json({ error: "Company administrators only." }, { status: 403 });
  }
  try {
    const body = requestSchema.parse(await request.json());
    const [org, existingPending] = await Promise.all([
      systemPrisma.organization.findUniqueOrThrow({
        where: { id: user.organizationId },
        select: { businessCategory: true, customBusinessCategory: true, categoryChangeApproved: true },
      }),
      systemPrisma.categoryChangeRequest.findFirst({
        where: { organizationId: user.organizationId, status: "PENDING" },
      }),
    ]);

    if (org.categoryChangeApproved) {
      return NextResponse.json({ error: "Your category change is already approved. Open Workspace Setup to update it." }, { status: 409 });
    }
    if (existingPending) {
      return NextResponse.json({ error: "A category change request is already pending OITS CRM Admin approval." }, { status: 409 });
    }

    const created = await systemPrisma.categoryChangeRequest.create({
      data: {
        organizationId: user.organizationId,
        requestedById: user.id,
        currentCategory: org.customBusinessCategory || org.businessCategory,
        requestedCategory: body.requestedCategory,
        reason: body.reason,
      },
    });
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
