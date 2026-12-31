import { NextResponse } from "next/server";
import type { FeatureLaunchMode, UserRole } from "@prisma/client";
import { systemPrisma } from "@/lib/prisma";
import { hasUserPermission } from "@/lib/rbac";

export const PRODUCTION_FEATURE_KEY = "production";
export const SOCIAL_MEDIA_FEATURE_KEY = "social-media";
export const STOCK_MANAGEMENT_FEATURE_KEY = "stock-management";
export type LaunchableFeatureKey =
  | typeof PRODUCTION_FEATURE_KEY
  | typeof SOCIAL_MEDIA_FEATURE_KEY
  | typeof STOCK_MANAGEMENT_FEATURE_KEY;

export const LAUNCHABLE_FEATURE_META: Record<
  LaunchableFeatureKey,
  { label: string; route: string; notificationTitle: string; notificationMessage: string }
> = {
  production: {
    label: "Production",
    route: "/production",
    notificationTitle: "Production preview is available",
    notificationMessage: "Open the Production page from the sidebar to see the coming soon preview.",
  },
  "social-media": {
    label: "Social Media Management",
    route: "/social-media",
    notificationTitle: "Social Media Management is available",
    notificationMessage: "Open Social Media Management from the sidebar to view the workspace preview.",
  },
  "stock-management": {
    label: "Stock Management",
    route: "/stock-management",
    notificationTitle: "Stock Management is available",
    notificationMessage: "Open Stock Management from the sidebar to view the workspace preview.",
  },
};

export function isLaunchableFeatureKey(value: string | null | undefined): value is LaunchableFeatureKey {
  return value === "production" || value === "social-media" || value === "stock-management";
}

// The selected-user rollout currently exposes only the video preview.
export const PRODUCTION_WORKSPACE_READY = false;
export const PRODUCTION_AVAILABLE_NOTIFICATION_TITLE = "Production preview is available";
export const PRODUCTION_AVAILABLE_NOTIFICATION_MESSAGE =
  "Open the Production page from the sidebar to see the coming soon preview.";

export type FeatureAccessUser = {
  id: string;
  organizationId: string;
  role: UserRole;
  roleTitle?: string | null;
  isOwner?: boolean;
  manageTeam?: boolean;
  permissions?: string[];
  isActive?: boolean;
};

export type ProductionAccessState = {
  mode: FeatureLaunchMode;
  launchedForUser: boolean;
  hasRolePermission: boolean;
  canAccess: boolean;
  canWrite: boolean;
};

export async function getFeatureLaunchAccessForUser(
  featureKey: LaunchableFeatureKey,
  user: FeatureAccessUser | null | undefined,
): Promise<ProductionAccessState> {
  if (!user) {
    return {
      mode: "DISABLED",
      launchedForUser: false,
      hasRolePermission: false,
      canAccess: false,
      canWrite: false,
    };
  }

  const isActive = user.isActive !== false;
  const hasRolePermission =
    featureKey === PRODUCTION_FEATURE_KEY ? hasUserPermission(user, "production:read") : true;
  const canWritePermission =
    featureKey === PRODUCTION_FEATURE_KEY ? hasUserPermission(user, "production:write") : false;

  const launchDelegate = (systemPrisma as unknown as { featureLaunch?: typeof systemPrisma.featureLaunch }).featureLaunch;
  const accessDelegate = (systemPrisma as unknown as { featureLaunchAccess?: typeof systemPrisma.featureLaunchAccess }).featureLaunchAccess;
  if (!launchDelegate || !accessDelegate) {
    return {
      mode: "DISABLED",
      launchedForUser: false,
      hasRolePermission,
      canAccess: false,
      canWrite: false,
    };
  }

  const launch = await launchDelegate.findUnique({
    where: { key: featureKey },
    select: { mode: true },
  });

  const mode: FeatureLaunchMode = launch?.mode ?? "DISABLED";
  let launchedForUser = false;

  if (isActive) {
    if (mode === "ALL_USERS") {
      launchedForUser = true;
    } else if (mode === "SELECTED_USERS") {
      const grant = await accessDelegate.findUnique({
        where: {
          featureKey_userId: {
            featureKey,
            userId: user.id,
          },
        },
        select: { id: true },
      });
      launchedForUser = Boolean(grant);
    }
  }

  const canAccess =
    launchedForUser &&
    (featureKey !== PRODUCTION_FEATURE_KEY || mode === "SELECTED_USERS" || hasRolePermission);

  return {
    mode,
    launchedForUser,
    hasRolePermission,
    canAccess,
    canWrite: canAccess && canWritePermission,
  };
}

export async function getProductionAccessForUser(
  user: FeatureAccessUser | null | undefined,
): Promise<ProductionAccessState> {
  return getFeatureLaunchAccessForUser(PRODUCTION_FEATURE_KEY, user);
}

export async function requireProductionAccess(
  user: FeatureAccessUser,
  options?: { write?: boolean },
): Promise<{ access: ProductionAccessState; errorResponse: NextResponse | null }> {
  const access = await getProductionAccessForUser(user);

  if (!PRODUCTION_WORKSPACE_READY) {
    return {
      access,
      errorResponse: NextResponse.json({ error: "Production workspace is coming soon.", comingSoon: true }, { status: 403 }),
    };
  }

  if (!access.launchedForUser) {
    return {
      access,
      errorResponse: NextResponse.json(
        {
          error: "Production is coming soon and has not been launched for your account yet.",
          comingSoon: true,
        },
        { status: 403 },
      ),
    };
  }

  if (!access.canAccess) {
    return {
      access,
      errorResponse: NextResponse.json(
        { error: "You do not have role permission to access Production." },
        { status: 403 },
      ),
    };
  }

  if (options?.write && !access.canWrite) {
    return {
      access,
      errorResponse: NextResponse.json(
        { error: "You do not have permission to modify Production records." },
        { status: 403 },
      ),
    };
  }

  return { access, errorResponse: null };
}
