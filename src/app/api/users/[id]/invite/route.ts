import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { accessibleOwnerIds } from "@/lib/org-access";
import { hasUserPermission } from "@/lib/rbac";
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    if (!user.isOwner && !user.manageTeam && !hasUserPermission(user, "users:manage")) throw new ApiError("Team management permission required.", 403);
    const { id } = await context.params;
    const target = await prisma.user.findFirst({ where: { id, archivedAt: null, isOwner: false } });
    if (!target || !(await accessibleOwnerIds(user)).includes(id)) throw new ApiError("Team account not found.", 404);
    const appUrl = process.env.APP_URL || (process.env.NODE_ENV !== "production" ? new URL(request.url).origin : undefined);
    if (!appUrl) throw new ApiError("Set APP_URL before creating invitation links.", 503);
    const kind = target.isActive ? "RESET_PASSWORD" : "INVITE";
    const token = randomBytes(32).toString("hex");
    await prisma.$transaction(async tx => {
      await tx.accountToken.deleteMany({ where: { userId: id, kind: { in: ["INVITE", "RESET_PASSWORD"] } } });
      await tx.accountToken.create({ data: { userId: id, kind, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 7 * 86400000) } });
    });
    const url = new URL("/accept-invite", appUrl); url.searchParams.set("token", token);
    return NextResponse.json({ inviteUrl: url.toString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return handleApiError(error); }
}
