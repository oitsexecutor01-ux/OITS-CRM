import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleApiError, ApiError } from "@/lib/api-helpers";
import { withRealtime } from "@/lib/realtime/publish";
import { getIstClock } from "@/lib/founder-announcements";

const ackSchema = z.object({
  slotKey: z.string().trim().min(1).max(40).optional(),
});

export const POST = withRealtime(
  "founder-announcements",
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;

    try {
      const { id } = await context.params;
      const announcement = await prisma.founderAnnouncement.findUnique({
        where: { id },
        include: { targets: { select: { userId: true } } },
      });
      if (!announcement) throw new ApiError("Announcement not found.", 404);

      if (
        announcement.audience === "SELECTED_STAFF" &&
        !announcement.targets.some((t) => t.userId === user.id)
      ) {
        throw new ApiError("You are not a recipient of this announcement.", 403);
      }

      const body = await request.json().catch(() => ({}));
      const parsed = ackSchema.parse(body);
      const slotKey = parsed.slotKey || `${getIstClock().dateKey}:VIEW`;

      await prisma.founderAnnouncementAck.upsert({
        where: {
          announcementId_userId_slotKey: {
            announcementId: id,
            userId: user.id,
            slotKey,
          },
        },
        update: { acknowledgedAt: new Date() },
        create: {
          organizationId: user.organizationId,
          announcementId: id,
          userId: user.id,
          slotKey,
        },
      });

      return NextResponse.json({ ok: true, slotKey });
    } catch (error) {
      return handleApiError(error);
    }
  },
);
