import { notFound, redirect } from "next/navigation";
import { getAuthenticatedUser } from "@/lib/auth";
import { getProductionAccessForUser } from "@/lib/feature-launch";
import { ProductionComingSoon } from "@/components/ProductionComingSoon";

export const instant = false;

export default async function ProductionPage() {
  const user = await getAuthenticatedUser();
  if (!user) redirect("/login?next=/production");

  const access = await getProductionAccessForUser(user);
  if (!access.canAccess) notFound();

  return <ProductionComingSoon />;
}
