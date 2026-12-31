import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { handleApiError, ApiError } from "@/lib/api-helpers";
import { withRealtime } from "@/lib/realtime/publish";
import {
  CATEGORY_LABEL_MAP,
  canManageFounderAnnouncements,
  isValidHHmm,
  resolveActivePopupSlot,
} from "@/lib/founder-announcements";

const createSchema = z.object({
  category: z.enum(["WEEKLY_PLAN", "MONTHLY_PLAN", "YEARLY_PLAN", "GOALS"]),
  title: z.string().trim().min(1, "Title is required.").max(180),
  message: z.string().trim().min(1, "Message is required.").max(4000),
  audience: z.enum(["ALL_STAFF", "SELECTED_STAFF"]).default("ALL_STAFF"),
  targetUserIds: z.array(z.string().min(1)).optional().default([]),
  startsAt: z.string().min(1, "Start date/time is required."),
  endsAt: z.string().min(1, "End date/time is required."),
  showMorningPopup: z.boolean().default(true),
  showEveningPopup: z.boolean().default(true),
  morningTime: z.string().trim().optional().nullable(),
  eveningTime: z.string().trim().optional().nullable(),
  requireAckBeforeCheckIn: z.boolean().default(true),
  isPinned: z.boolean().default(false),
});

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    const now = new Date();
    const canManage = canManageFounderAnnouncements(user);

    const [configRow, staffMembers] = await Promise.all([
      prisma.founderAnnouncementConfig.findUnique({
        where: { organizationId: user.organizationId },
      }),
      canManage
        ? prisma.user.findMany({
            where: { isActive: true },
            orderBy: [{ name: "asc" }],
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
              orgRole: true,
              roleTitle: true,
              department: true,
              departmentName: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const config = {
      morningTime: configRow?.morningTime ?? "09:00",
      eveningTime: configRow?.eveningTime ?? "16:00",
    };

    const announcements = await prisma.founderAnnouncement.findMany({
      where: canManage
        ? undefined
        : {
            startsAt: { lte: now },
            endsAt: { gte: now },
            OR: [
              { audience: "ALL_STAFF" },
              { targets: { some: { userId: user.id } } },
            ],
          },
      orderBy: [{ isPinned: "desc" }, { createdAt: "desc" }],
      include: {
        createdBy: { select: { id: true, name: true, roleTitle: true } },
        targets: {
          include: {
            user: { select: { id: true, name: true, email: true, departmentName: true } },
          },
        },
        acks: {
          ...(canManage ? {} : { where: { userId: user.id } }),
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
          orderBy: { acknowledgedAt: "desc" },
        },
      },
    });

    const totalActiveStaffCount = canManage
      ? staffMembers.filter((m) => m.id !== user.id).length
      : 0;

    const formatted = announcements.map((item) => {
      const slot = resolveActivePopupSlot(item, config, now);
      const userAckedSlot = slot
        ? item.acks.some((ack) => ack.userId === user.id && ack.slotKey === slot.slotKey)
        : false;
      const userAckedAny = item.acks.some((ack) => ack.userId === user.id);

      const uniqueAckUsers = new Map<string, { id: string; name: string; email: string; acknowledgedAt: Date }>();
      for (const ack of item.acks) {
        if (!uniqueAckUsers.has(ack.userId)) {
          uniqueAckUsers.set(ack.userId, {
            id: ack.user.id,
            name: ack.user.name,
            email: ack.user.email,
            acknowledgedAt: ack.acknowledgedAt,
          });
        }
      }

      const recipientCount =
        item.audience === "ALL_STAFF"
          ? totalActiveStaffCount
          : item.targets.length;

      return {
        id: item.id,
        category: item.category,
        title: item.title,
        message: item.message,
        audience: item.audience,
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        showMorningPopup: item.showMorningPopup,
        showEveningPopup: item.showEveningPopup,
        morningTime: item.morningTime,
        eveningTime: item.eveningTime,
        requireAckBeforeCheckIn: item.requireAckBeforeCheckIn,
        isPinned: item.isPinned,
        createdBy: item.createdBy,
        createdAt: item.createdAt,
        updatedAt: item.updatedAt,
        targets: item.targets.map((t) => t.user),
        acknowledgedCount: uniqueAckUsers.size,
        acknowledgedUsers: canManage ? Array.from(uniqueAckUsers.values()) : [],
        recipientCount,
        activeSlot: slot,
        isAcknowledgedForSlot: userAckedSlot,
        isAcknowledgedAny: userAckedAny,
        status:
          now < item.startsAt
            ? "SCHEDULED"
            : now > item.endsAt
              ? "EXPIRED"
              : "ACTIVE",
      };
    });

    const pendingPopups = formatted.filter(
      (item) =>
        !canManage &&
        item.status === "ACTIVE" &&
        item.activeSlot !== null &&
        !item.isAcknowledgedForSlot,
    );

    return NextResponse.json({
      canManage,
      config,
      announcements: formatted,
      pendingPopups,
      hasBlockingPopup: pendingPopups.some((item) => item.requireAckBeforeCheckIn),
      staffMembers,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export const POST = withRealtime("founder-announcements", async (request: NextRequest) => {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  try {
    if (!canManageFounderAnnouncements(user)) {
      throw new ApiError("Only the Founder can publish founder announcements.", 403);
    }

    const body = await request.json().catch(() => {
      throw new ApiError("Invalid request body.", 400);
    });
    const parsed = createSchema.parse(body);

    const startsAt = new Date(parsed.startsAt);
    const endsAt = new Date(parsed.endsAt);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
      throw new ApiError("Invalid start or end date/time.", 400);
    }
    if (endsAt <= startsAt) {
      throw new ApiError("End date/time must be after start date/time.", 400);
    }
    if (parsed.morningTime && !isValidHHmm(parsed.morningTime)) {
      throw new ApiError("Morning time must be in HH:mm format.", 400);
    }
    if (parsed.eveningTime && !isValidHHmm(parsed.eveningTime)) {
      throw new ApiError("Evening time must be in HH:mm format.", 400);
    }

    const targetIds = Array.from(new Set(parsed.targetUserIds));
    if (parsed.audience === "SELECTED_STAFF") {
      if (targetIds.length === 0) {
        throw new ApiError("Select at least one staff member.", 400);
      }
      const validUsers = await prisma.user.findMany({
        where: { id: { in: targetIds }, isActive: true },
        select: { id: true },
      });
      if (validUsers.length !== targetIds.length) {
        throw new ApiError("One or more selected staff members are invalid or inactive.", 400);
      }
    }

    const created = await prisma.founderAnnouncement.create({
      data: {
        organizationId: user.organizationId,
        category: parsed.category,
        title: parsed.title,
        message: parsed.message,
        audience: parsed.audience,
        startsAt,
        endsAt,
        showMorningPopup: parsed.showMorningPopup,
        showEveningPopup: parsed.showEveningPopup,
        morningTime: parsed.morningTime || null,
        eveningTime: parsed.eveningTime || null,
        requireAckBeforeCheckIn: parsed.requireAckBeforeCheckIn,
        isPinned: parsed.isPinned,
        createdById: user.id,
        ...(parsed.audience === "SELECTED_STAFF"
          ? {
              targets: {
                createMany: {
                  data: targetIds.map((userId) => ({
                    organizationId: user.organizationId,
                    userId,
                  })),
                },
              },
            }
          : {}),
      },
      include: {
        createdBy: { select: { id: true, name: true, roleTitle: true } },
        targets: {
          include: {
            user: { select: { id: true, name: true, email: true, departmentName: true } },
          },
        },
      },
    });

    const recipientUsers =
      parsed.audience === "ALL_STAFF"
        ? await prisma.user.findMany({
            where: { isActive: true, id: { not: user.id } },
            select: { id: true },
          })
        : targetIds.filter((id) => id !== user.id).map((id) => ({ id }));

    if (recipientUsers.length > 0) {
      await prisma.inAppNotification.createMany({
        data: recipientUsers.map((recipient) => ({
          organizationId: user.organizationId,
          userId: recipient.id,
          title: `Founder ${CATEGORY_LABEL_MAP[parsed.category]}: ${parsed.title}`,
          message: parsed.message.slice(0, 180),
          href: "/announcements",
          featureKey: "founder-announcements",
        })),
      });
    }

    return NextResponse.json({ announcement: created }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
});
