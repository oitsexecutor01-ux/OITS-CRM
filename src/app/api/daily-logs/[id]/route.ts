import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { dailyLogAuthorScope } from "@/lib/org-access";
import { canReviewDailyLog, dailyLogActionSchema, updateDailyLogSchema } from "@/lib/daily-logs";

async function PATCHHandler(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { user, errorResponse } = await requireAuth();
    if (errorResponse) return errorResponse;
    const { id } = await context.params;
    const body = await request.json();
    const isAction = body && typeof body === "object" && "action" in body;
    const input = isAction ? dailyLogActionSchema.parse(body) : updateDailyLogSchema.parse(body);
    const authorScope = await dailyLogAuthorScope(user);
    await prisma.$transaction(async tx => {
      const existing = await tx.dailyLog.findUnique({ where: { id, author: authorScope }, include: { author: true } });
      if (!existing) throw new ApiError("Daily log not found.", 404);
      if (existing.version !== input.version) throw new ApiError("This daily log changed. Refresh and try again.", 409);
      const own = user.id === existing.authorId;
      let action: string;
      let remark = "";
      let data: Prisma.DailyLogUpdateManyMutationInput;
      if ("action" in input) {
        action = input.action;
        remark = input.remark;
        if (action === "START") {
          if (!own) throw new ApiError("Only the log author can start this work.", 403);
          if (existing.status !== "APPROVED") throw new ApiError("Work can start only after approval.", 409);
          data = { status: "IN_PROGRESS", startedAt: new Date() };
        } else {
          if (!canReviewDailyLog(user, existing.author)) throw new ApiError("Only a reporting superior can review this log. Self-approval is not allowed.", 403);
          if (existing.status !== "PENDING_APPROVAL") throw new ApiError("Only pending submissions can be reviewed.", 409);
          data = { status: action === "APPROVE" ? "APPROVED" : "CHANGES_REQUESTED", reviewRemark: remark, approvedAt: action === "APPROVE" ? new Date() : null };
        }
      } else {
        if (!own) throw new ApiError("You can only edit your own daily logs.", 403);
        const { version: _version, ...fields } = input;
        void _version;
        const beforeStart = ["PENDING_APPROVAL", "CHANGES_REQUESTED", "APPROVED"].includes(existing.status);
        if (beforeStart && (input.status !== "PENDING_APPROVAL" || input.minutes !== 0)) throw new ApiError("Submit the work for approval with zero time spent before starting.");
        if (!beforeStart && !["IN_PROGRESS", "COMPLETED", "BLOCKED"].includes(input.status)) throw new ApiError("Choose a valid work progress status.");
        action = beforeStart ? "RESUBMIT" : "UPDATE";
        data = { ...fields, ...(beforeStart ? { status: "PENDING_APPROVAL", approvedAt: null, startedAt: null, reviewRemark: "" } : {}) };
      }
      const result = await tx.dailyLog.updateMany({
        where: { id, authorId: existing.authorId, version: input.version, status: existing.status },
        data: { ...data, updatedById: user.id, version: { increment: 1 } },
      });
      if (!result.count) throw new ApiError("This daily log changed. Refresh and try again.", 409);
      const latest = await tx.dailyLog.findUniqueOrThrow({ where: { id } });
      await tx.dailyLogHistory.create({ data: {
        logId: id, actorId: user.id, action, fromStatus: existing.status, toStatus: latest.status, remark,
        snapshot: JSON.parse(JSON.stringify(latest)) as Prisma.InputJsonObject,
      } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000, maxWait: 10000 });
    return NextResponse.json({ success: true });
  } catch (error) { return handleApiError(error); }
}

export const PATCH = withRealtime("daily-logs", PATCHHandler);
