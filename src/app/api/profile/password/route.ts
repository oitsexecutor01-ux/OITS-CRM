import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { ApiError, handleApiError } from "@/lib/api-helpers";

const passwordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password.").max(1024),
  newPassword: z.string().min(6, "New password must be at least 6 characters.")
    .refine(value => Buffer.byteLength(value, "utf8") <= 72, "New password must be 72 bytes or fewer.")
    .refine(value => value.trim().length > 0, "New password cannot contain only spaces."),
  confirmPassword: z.string(),
}).strict().refine(value => value.newPassword === value.confirmPassword, {
  message: "New passwords do not match.", path: ["confirmPassword"],
});

export async function PATCH(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const input = passwordSchema.parse(await request.json());
    const account = await prisma.user.findUnique({
      where: { id: user.id, isActive: true, archivedAt: null },
      select: { passwordHash: true },
    });
    if (!account) throw new ApiError("Account not found.", 404);
    if (!await bcrypt.compare(input.currentPassword, account.passwordHash)) {
      throw new ApiError("Current password is incorrect.");
    }
    if (await bcrypt.compare(input.newPassword, account.passwordHash)) {
      throw new ApiError("Choose a new password different from your current password.");
    }
    const updated = await prisma.user.updateMany({
      where: { id: user.id, isActive: true, archivedAt: null, passwordHash: account.passwordHash },
      data: { passwordHash: await bcrypt.hash(input.newPassword, 10) },
    });
    if (updated.count !== 1) {
      throw new ApiError("Your account changed. Refresh and try again.", 409);
    }
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}
