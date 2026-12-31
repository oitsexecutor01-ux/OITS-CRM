import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleApiError, ApiError } from "@/lib/api-helpers";
import { withRealtime } from "@/lib/realtime/publish";
import { canManageFounderAnnouncements, isValidHHmm } from "@/lib/founder-announcements";

const patchSchema = z.object({
  category: z.enum(["WEEKLY_PLAN", "MONTHLY_PLAN", "YEARLY_PLAN", "GOALS"]).optional(),
  title: z.string().trim().min(1).max(180).optional(),
  message: z.string().trim().min(1).max(4000).optional(),
  audience: z.enum(["ALL_STAFF", "SELECTED_STAFF"]).optional(),
  targetUserIds: z.array(z.string().min(1)).optional(),
  startsAt: z.string().optional(),
  endsAt: z.string().optional(),
  showMorningPopup: z.boolean().optional(),
  showEveningPopup: z.boolean().optional(),
  morningTime: z.string().trim().nullable().optional(),
  eveningTime: z.string().trim().nullable().optional(),
  requireAckBeforeCheckIn: z.boolean().optional(),
  isPinned: z.boolean().optional(),
});

export const PATCH = withRealtime(
  "founder-announcements",
  async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;

    try {
      if (!canManageFounderAnnouncements(user)) {
        throw new ApiError("Only the Founder can update founder announcements.", 403);
      }

      const { id } = await context.params;
      const existing = await prisma.founderAnnouncement.findUnique({ where: { id } });
      if (!existing) throw new ApiError("Announcement not found.", 404);

      const body = await request.json().catch(() => {
        throw new ApiError("Invalid request body.", 400);
      });
      const parsed = patchSchema.parse(body);

      const startsAt = parsed.startsAt ? new Date(parsed.startsAt) : existing.startsAt;
      const endsAt = parsed.endsAt ? new Date(parsed.endsAt) : existing.endsAt;
      if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
        throw new ApiError("End date/time must be after start date/time.", 400);
      }
      if (parsed.morningTime && !isValidHHmm(parsed.morningTime)) {
        throw new ApiError("Morning time must be in HH:mm format.", 400);
      }
      if (parsed.eveningTime && !isValidHHmm(parsed.eveningTime)) {
        throw new ApiError("Evening time must be in HH:mm format.", 400);
      }

      const nextAudience = parsed.audience ?? existing.audience;
      if (nextAudience === "SELECTED_STAFF" && parsed.targetUserIds && parsed.targetUserIds.length === 0) {
        throw new ApiError("Select at least one staff member.", 400);
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (parsed.targetUserIds !== undefined || parsed.audience === "ALL_STAFF") {
          await tx.founderAnnouncementTarget.deleteMany({ where: { announcementId: id } });
          if (nextAudience === "SELECTED_STAFF" && parsed.targetUserIds?.length) {
            await tx.founderAnnouncementTarget.createMany({
              data: Array.from(new Set(parsed.targetUserIds)).map((userId) => ({
                organizationId: user.organizationId,
                announcementId: id,
                userId,
              })),
            });
          }
        }

        return tx.founderAnnouncement.update({
          where: { id },
          data: {
            ...(parsed.category !== undefined ? { category: parsed.category } : {}),
            ...(parsed.title !== undefined ? { title: parsed.title } : {}),
            ...(parsed.message !== undefined ? { message: parsed.message } : {}),
            ...(parsed.audience !== undefined ? { audience: parsed.audience } : {}),
            startsAt,
            endsAt,
            ...(parsed.showMorningPopup !== undefined ? { showMorningPopup: parsed.showMorningPopup } : {}),
            ...(parsed.showEveningPopup !== undefined ? { showEveningPopup: parsed.showEveningPopup } : {}),
            ...(parsed.morningTime !== undefined ? { morningTime: parsed.morningTime || null } : {}),
            ...(parsed.eveningTime !== undefined ? { eveningTime: parsed.eveningTime || null } : {}),
            ...(parsed.requireAckBeforeCheckIn !== undefined
              ? { requireAckBeforeCheckIn: parsed.requireAckBeforeCheckIn }
              : {}),
            ...(parsed.isPinned !== undefined ? { isPinned: parsed.isPinned } : {}),
          },
        });
      });

      return NextResponse.json({ announcement: updated });
    } catch (error) {
      return handleApiError(error);
    }
  },
);

export const DELETE = withRealtime(
  "founder-announcements",
  async (_request: NextRequest, context: { params: Promise<{ id: string }> }) => {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;

    try {
      if (!canManageFounderAnnouncements(user)) {
        throw new ApiError("Only the Founder can delete founder announcements.", 403);
      }

      const { id } = await context.params;
      const existing = await prisma.founderAnnouncement.findUnique({ where: { id } });
      if (!existing) throw new ApiError("Announcement not found.", 404);

      await prisma.founderAnnouncement.delete({ where: { id } });
      return NextResponse.json({ ok: true });
    } catch (error) {
      return handleApiError(error);
    }
  },
);
