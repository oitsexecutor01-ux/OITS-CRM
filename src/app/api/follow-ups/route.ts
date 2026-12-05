import { followUpDetailsData } from "@/lib/follow-up-details-server";
import { canManageScheduledWork } from "@/lib/workflow-work";
import { appointmentAssignees } from "@/lib/appointment-assignment";
import { teamUserSelect } from "@/lib/org-access";
import { hasPermission } from "@/lib/rbac";
import { z } from "zod";
import { WORKFLOW_STEPS } from "@/lib/workflow-calendar";
import { crmReadScopes } from "@/lib/org-access";
import { assertLinkedWork, assertScopedAssignment } from "@/lib/work-access";
import { validateCompanyLinks } from "@/lib/record-links";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { followUpSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";
import { getIstDayRange, parseIstDateTime } from "@/lib/timezone";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("followups:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const view = (searchParams.get("view") || "TODAY").toUpperCase();
    const assignedToId = searchParams.get("assignedToId")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "";

    const scope = await crmReadScopes(user);
    const where: Prisma.FollowUpWhereInput = { AND: [scope.followUp] };
    const step = searchParams.get("step");
    if (step) where.workflowStep = z.enum(WORKFLOW_STEPS).parse(step);
    if (assignedToId) where.assignedToId = assignedToId;
    if (status) where.status = status as Prisma.EnumFollowUpStatusFilter;

    const now = new Date();
    if (view === "YESTERDAY") {
      const { start, end } = getIstDayRange(-1);
      where.dueAt = { gte: start, lte: end };
    } else if (view === "TODAY") {
      const { start, end } = getIstDayRange(0);
      where.dueAt = { gte: start, lte: end };
    } else if (view === "TOMORROW") {
      const { start, end } = getIstDayRange(1);
      where.dueAt = { gte: start, lte: end };
    } else if (view === "MISSED") {
      where.dueAt = { lt: now };
      where.status = { in: ["PENDING", "SNOOZED"] };
    }

    const followUps = await prisma.followUp.findMany({
      where,
      orderBy: { dueAt: "asc" },
      include: {
        company: { select: { id: true, name: true, city: true } },
        enquiry: { where: scope.enquiry, select: { id: true, title: true, stage: true } },
        assignedTo: { select: { id: true, name: true, role: true } },
        reminders: {
          where: scope.reminder,
          orderBy: { remindAt: "desc" },
          take: 1,
        },
      },
    });

    const members = await prisma.user.findMany({ where: { archivedAt: null }, select: teamUserSelect });
    return NextResponse.json({ followUps: followUps.map(row => ({ ...row,
      canManage: hasPermission(user.role, "followups:write") && canManageScheduledWork(user, row.assignedToId, members),
      reassignMembers: hasPermission(user.role, "followups:write") ? appointmentAssignees(user, row.assignedToId, members).map(member => ({ id: member.id, name: member.name })) : [],
    })) });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("followups:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = followUpSchema.parse(body);
    await assertLinkedWork(prisma, user, parsed);
    await assertScopedAssignment(user, parsed.assignedToId || user.id);

    const dueAt = parseIstDateTime(parsed.dueAt);
    if (Number.isNaN(dueAt.getTime())) {
      return NextResponse.json({ error: "Invalid due date/time." }, { status: 400 });
    }

    const details = followUpDetailsData(parsed, dueAt);
    const assignedToId = parsed.assignedToId || user.id;
    const remindAt = new Date(dueAt.getTime() - parsed.reminderMinutesBefore * 60 * 1000);

    const followUp = await prisma.$transaction(async (tx) => {
      await validateCompanyLinks(tx, parsed);
      const created = await tx.followUp.create({
        data: {
          ...details,
          title: parsed.title,
          notes: parsed.notes || null,
          dueAt,
          reminderMinutesBefore: parsed.reminderMinutesBefore,
          companyId: parsed.companyId,
          enquiryId: parsed.enquiryId || null,
          ...(parsed.enquiryId ? { workflowStep: "ENQUIRY", workflowRecordId: parsed.enquiryId, workflowOriginStep: "ENQUIRY", workflowOriginRecordId: parsed.enquiryId } : {}),
          assignedToId,
          createdById: user.id,
        },
        include: {
          company: { select: { id: true, name: true } },
          enquiry: { select: { id: true, title: true } },
          assignedTo: { select: { id: true, name: true } },
        },
      });

      await tx.reminder.create({
        data: {
          title: `Follow-up: ${created.title}`,
          message: created.enquiry
            ? `${created.company.name} — ${created.enquiry.title}`
            : created.company.name,
          remindAt,
          minutesBefore: parsed.reminderMinutesBefore,
          targetType: "FOLLOW_UP",
          followUpId: created.id,
          userId: assignedToId,
        },
      });

      return created;
    });

    return NextResponse.json({ followUp }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
