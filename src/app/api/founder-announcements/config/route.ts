import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleApiError, ApiError } from "@/lib/api-helpers";
import { withRealtime } from "@/lib/realtime/publish";
import { canManageFounderAnnouncements, isValidHHmm } from "@/lib/founder-announcements";

const configSchema = z.object({
  morningTime: z.string().trim().refine(isValidHHmm, "Morning time must be HH:mm."),
  eveningTime: z.string().trim().refine(isValidHHmm, "Evening time must be HH:mm."),
});

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const config = await prisma.founderAnnouncementConfig.findUnique({
      where: { organizationId: user.organizationId },
    });
    return NextResponse.json({
      config: {
        morningTime: config?.morningTime ?? "09:00",
        eveningTime: config?.eveningTime ?? "16:00",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export const PATCH = withRealtime("founder-announcements", async (request: NextRequest) => {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    if (!canManageFounderAnnouncements(user)) {
      throw new ApiError("Only the Founder can configure announcement popup times.", 403);
    }

    const body = await request.json().catch(() => {
      throw new ApiError("Invalid request body.", 400);
    });
    const parsed = configSchema.parse(body);

    const config = await prisma.founderAnnouncementConfig.upsert({
      where: { organizationId: user.organizationId },
      update: {
        morningTime: parsed.morningTime,
        eveningTime: parsed.eveningTime,
        updatedById: user.id,
      },
      create: {
        organizationId: user.organizationId,
        morningTime: parsed.morningTime,
        eveningTime: parsed.eveningTime,
        updatedById: user.id,
      },
    });

    return NextResponse.json({
      config: {
        morningTime: config.morningTime,
        eveningTime: config.eveningTime,
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
});
