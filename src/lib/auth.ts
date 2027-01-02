import { retryDatabaseRead } from "./database-read";
import { SESSION_COOKIE_NAME, verifySessionToken, type SessionPayload } from "./session-token";
import { requestPermission } from "./request-permission";
import { withSystemAccess } from "./tenant-context";
import { frontendBearer, isSplitFrontend } from "./split-hosting";
import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import { prisma } from "./prisma";
import { handleApiError } from "./api-helpers";
import { forbiddenResponse, hasPermission, type Permission } from "./rbac";
import { isModuleAllowed } from "./module-control";

export { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS, signSessionToken, verifySessionToken } from "./session-token";
export type { SessionPayload } from "./session-token";

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  let token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  try {
    const requestHeaders = await headers();
    if (isSplitFrontend(requestHeaders)) token = frontendBearer(requestHeaders);
  } catch { /* Cookie-only request contexts remain supported. */ }
  if (!token) return null;
  return verifySessionToken(token);
}

export async function getAuthenticatedUser() {
  const session = await getSession();
  if (!session) return null;
  try {
    const user = await retryDatabaseRead(() => withSystemAccess(() => prisma.user.findUnique({
      where: { id: session.sub, organization: { isSuspended: false } },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        organizationId: true, roleTitle: true, departmentName: true, isOwner: true, manageTeam: true, permissions: true, hiddenSidebarItems: true,
        orgRole: true,
        department: true,
        division: true,
        reportsToId: true,
        isActive: true,
        organization: {
          select: {
            id: true,
            name: true,
            businessCategory: true,
            companySize: true,
            subscriptionPlan: true,
            customBusinessCategory: true,
            enabledFeatures: true,
            disabledModules: true,
            featuresConfigured: true,
            onboardingCompleted: true,
            categoryChangeApproved: true,
          },
        },
      },
    })));
    if (!user || !user.isActive) return null;
    return user;
  } catch {
    return null;
  }
}

export async function requireAuth(permission?: Permission, plusFeature?: string) {
  const session = await getSession();
  if (!session) {
    return {
      user: null,
      errorResponse: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
    };
  }

  try {
    const user = await retryDatabaseRead(() => withSystemAccess(() => prisma.user.findUnique({
      where: { id: session.sub, organization: { isSuspended: false } },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        organizationId: true, roleTitle: true, departmentName: true, isOwner: true, manageTeam: true, permissions: true, hiddenSidebarItems: true,
        orgRole: true,
        department: true,
        division: true,
        reportsToId: true,
        isActive: true,
        organization: {
          select: {
            id: true,
            name: true,
            businessCategory: true,
            companySize: true,
            subscriptionPlan: true,
            customBusinessCategory: true,
            enabledFeatures: true,
            disabledModules: true,
            featuresConfigured: true,
            onboardingCompleted: true,
            categoryChangeApproved: true,
          },
        },
      },
    })));

    if (!user || !user.isActive) {
      return {
        user: null,
        errorResponse: NextResponse.json({ error: "Account is inactive or not found." }, { status: 401 }),
      };
    }

    let routePath = "";
    let routeMethod = "GET";
    try {
      const h = await headers();
      routePath = h.get("x-crm-path") || "";
      routeMethod = h.get("x-crm-method") || "GET";
    } catch { /* Direct server calls have no proxy headers. */ }
    if (!isModuleAllowed(routePath, user.organization?.disabledModules)) {
      return { user: null, errorResponse: NextResponse.json({ error: "This module is disabled for your company." }, { status: 403 }) };
    }

    let implied: Permission | undefined;
    if (user.roleTitle && !user.isOwner) {
      implied = requestPermission(routePath, routeMethod);
    }
    if ([permission, implied].some(required => required && !(user.isOwner || (user.roleTitle ? (required.startsWith("users:") && user.manageTeam) || user.permissions.includes(required) : hasPermission(user.role, required))))) {
      return {
        user: null,
        errorResponse: forbiddenResponse(),
      };
    }

    if (plusFeature && user.organization?.subscriptionPlan === "starter") {
      return { user: null, errorResponse: NextResponse.json({ code: "SUBSCRIPTION_LIMIT", nextPlan: "Plus", error: `${plusFeature} requires Plus or Team.` }, { status: 402 }) };
    }
    return { user, errorResponse: null };
  } catch (error) {
    return { user: null, errorResponse: handleApiError(error) };
  }
}
