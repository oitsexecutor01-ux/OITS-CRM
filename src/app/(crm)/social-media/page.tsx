import { notFound, redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import { getFeatureLaunchAccessForUser, SOCIAL_MEDIA_FEATURE_KEY } from "@/lib/feature-launch";
import ClientPage from "./ClientPage";

// AppShell mounts this page only after browser authentication completes.
// Its client-rendered contents cannot participate in static instant validation.
export const instant = false;

export default async function SocialMediaManagementPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/social-media");

  const access = await getFeatureLaunchAccessForUser(SOCIAL_MEDIA_FEATURE_KEY, user);
  if (!access.canAccess) notFound();

  return <ClientPage />;
}
