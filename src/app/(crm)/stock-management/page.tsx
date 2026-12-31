import { notFound, redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import { getFeatureLaunchAccessForUser, STOCK_MANAGEMENT_FEATURE_KEY } from "@/lib/feature-launch";
import ClientPage from "./ClientPage";

// AppShell mounts this page only after browser authentication completes.
// Its client-rendered contents cannot participate in static instant validation.
export const instant = false;

export default async function StockManagementPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/stock-management");

  const access = await getFeatureLaunchAccessForUser(STOCK_MANAGEMENT_FEATURE_KEY, user);
  if (!access.canAccess) notFound();

  return <ClientPage />;
}
