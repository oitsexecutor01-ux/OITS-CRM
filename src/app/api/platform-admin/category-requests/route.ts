import { NextResponse } from "next/server";
import { z } from "zod";
import { systemPrisma as db } from "@/lib/prisma";
import { getPlatformAdmin, requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { handleApiError } from "@/lib/api-helpers";

const actionSchema = z.object({
  id: z.string().min(1),
  action: z.enum(["APPROVE", "REJECT"]),
});

export async function GET() {
  const denied = await requirePlatformAdmin();
  if (denied) return denied;
  try {
    const requests = await db.categoryChangeRequest.findMany({
      orderBy: [{ createdAt: "desc" }],
      take: 50,
      include: {
        organization: { select: { id: true, name: true, businessCategory: true, customBusinessCategory: true } },
        requestedBy: { select: { id: true, name: true, email: true } },
      },
    });
    return NextResponse.json({ requests }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request) {
  const denied = await requirePlatformAdmin(request);
  if (denied) return denied;
  try {
    const admin = await getPlatformAdmin(request);
    const { id, action } = actionSchema.parse(await request.json());
    const existing = await db.categoryChangeRequest.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: "Category change request not found." }, { status: 404 });
    }
    if (existing.status !== "PENDING") {
      return NextResponse.json({ error: "Only pending requests can be reviewed." }, { status: 409 });
    }

    const updated = await db.$transaction(async (tx) => {
      const req = await tx.categoryChangeRequest.update({
        where: { id },
        data: {
          status: action === "APPROVE" ? "APPROVED" : "REJECTED",
          reviewedByEmail: admin?.email ?? "platform-admin",
          reviewedAt: new Date(),
        },
      });
      if (action === "APPROVE") {
        await tx.organization.update({
          where: { id: existing.organizationId },
          data: { categoryChangeApproved: true },
        });
      }
      return req;
    });

    return NextResponse.json({ request: updated });
  } catch (error) {
    return handleApiError(error);
  }
}
