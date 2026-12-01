import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { updateUserSchema } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user: currentUser, errorResponse } = await requireAuth("users:manage");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateUserSchema.parse(body);

    if (id === currentUser.id && parsed.isActive === false) {
      return NextResponse.json(
        { error: "You cannot deactivate your own account." },
        { status: 400 }
      );
    }

    if (id === currentUser.id && parsed.role && parsed.role !== "FOUNDER_ADMIN") {
      return NextResponse.json(
        { error: "You cannot remove your own administrator role." },
        { status: 400 }
      );
    }

    const data: Record<string, unknown> = {};
    if (parsed.name !== undefined) data.name = parsed.name;
    if (parsed.email !== undefined) data.email = parsed.email.toLowerCase();
    if (parsed.role !== undefined) data.role = parsed.role;
    if (parsed.isActive !== undefined) data.isActive = parsed.isActive;
    if (parsed.password) {
      data.passwordHash = await bcrypt.hash(parsed.password, 10);
    }

    const updated = await prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    return NextResponse.json({ user: updated });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { user: currentUser, errorResponse } = await requireAuth("users:manage");
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    if (id === currentUser.id) {
      return NextResponse.json(
        { error: "You cannot delete your own account." },
        { status: 400 }
      );
    }

    await prisma.user.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2003"
    ) {
      return NextResponse.json(
        {
          error:
            "Cannot delete this user because they have linked tasks, daily logs, or attendance records. Deactivate them instead.",
        },
        { status: 400 }
      );
    }
    return handleApiError(error);
  }
}
