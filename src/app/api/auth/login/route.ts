import { attachFrontendSession } from "@/lib/split-hosting";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { systemPrisma as prisma } from "@/lib/prisma";
import { loginSchema } from "@/lib/validators";
import { signSessionToken, SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { retryDatabaseRead } from "@/lib/database-read";

function matchesLocalFounder(email: string, password: string) {
  const founderEmail = process.env.FOUNDER_EMAIL?.trim().toLowerCase();
  const founderPassword = process.env.FOUNDER_PASSWORD;
  if (process.env.NODE_ENV === "production" || !founderEmail || email !== founderEmail || !founderPassword) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(password), digest(founderPassword));
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.parse(body);

    const email = parsed.email.toLowerCase();
    const userFields = { id: true, name: true, email: true, role: true, isActive: true, passwordHash: true, organizationId: true, organization: { select: { isSuspended: true } } } as const;
    let user = await retryDatabaseRead(() => prisma.user.findUnique({ where: { email }, select: userFields }));
    if (!user && matchesLocalFounder(email, parsed.password)) {
      await prisma.user.createMany({
        data: {
          email,
          name: "Founder",
          passwordHash: await bcrypt.hash(parsed.password, 10),
          role: "FOUNDER_ADMIN",
          orgRole: "FOUNDER", isOwner: true, manageTeam: true,
        },
        skipDuplicates: true,
      });
      user = await retryDatabaseRead(() => prisma.user.findUnique({ where: { email }, select: userFields }));
    }

    if (!user) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const valid = await bcrypt.compare(parsed.password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    if (!user.isActive) {
      return NextResponse.json({ error: "This account is inactive. Accept your staff invitation or ask your company owner to activate it.", code: "ACCOUNT_INACTIVE" }, { status: 401 });
    }

    if (user.organization?.isSuspended) {
      return NextResponse.json({ error: "This company is suspended. Contact the platform administrator.", code: "COMPANY_SUSPENDED" }, { status: 403 });
    }

    const token = await signSessionToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    const response = NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_MAX_AGE_SECONDS,
    });

    attachFrontendSession(response, request, token);
    return response;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2022") {
      return NextResponse.json({ error: "The CRM database schema needs its pending migration before sign-in." }, { status: 503 });
    }
    return handleApiError(error);
  }
}
