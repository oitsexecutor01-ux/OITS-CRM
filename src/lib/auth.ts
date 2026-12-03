import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type { UserRole } from "@prisma/client";
import { prisma } from "./prisma";
import { handleApiError } from "./api-helpers";
import { forbiddenResponse, hasPermission, type Permission } from "./rbac";

export const SESSION_COOKIE_NAME = "oits_crm_session";

export interface SessionPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("JWT_SECRET environment variable must be set and at least 16 characters.");
    }
    return new TextEncoder().encode("oits-crm-dev-secret-change-in-production-min-32-chars");
  }
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({
    email: payload.email,
    name: payload.name,
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getJwtSecret());
}

export async function verifySessionToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (!payload.sub || typeof payload.email !== "string" || typeof payload.role !== "string") {
      return null;
    }
    return {
      sub: payload.sub,
      email: payload.email,
      name: typeof payload.name === "string" ? payload.name : payload.email,
      role: payload.role as UserRole,
    };
  } catch {
    return null;
  }
}

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export async function getAuthenticatedUser() {
  const session = await getSession();
  if (!session) return null;
  try {
    const user = await prisma.user.findUnique({
      where: { id: session.sub },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        orgRole: true,
        department: true,
        division: true,
        reportsToId: true,
        isActive: true,
      },
    });
    if (!user || !user.isActive) return null;
    return user;
  } catch {
    return null;
  }
}

export async function requireAuth(permission?: Permission) {
  const session = await getSession();
  if (!session) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
    };
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: session.sub },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        orgRole: true,
        department: true,
        division: true,
        reportsToId: true,
        isActive: true,
      },
    });

    if (!user || !user.isActive) {
      return {
        user: null,
        errorResponse: NextResponse.json({ error: "Account is inactive or not found." }, { status: 401 }),
      };
    }

    if (permission && !hasPermission(user.role, permission)) {
      return {
        user: null,
        errorResponse: forbiddenResponse(),
      };
    }

    return { user, errorResponse: null };
  } catch (error) {
    return { user: null, errorResponse: handleApiError(error) };
  }
}
