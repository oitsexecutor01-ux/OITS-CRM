import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { LogoLoader } from "@/components/LogoLoader";
import { headers } from "next/headers";
import { getAuthenticatedUser } from "@/lib/auth";
import { isModuleAllowed } from "@/lib/module-control";

// AppShell verifies the session in the browser before mounting protected pages.
// Those pages are intentionally absent from the initial render, so instant
// navigation validation cannot inspect them until authentication has finished.
export const instant = false;

export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  const path = (await headers()).get("x-crm-path") || "/";
  const user = await getAuthenticatedUser();
  if (user && !isModuleAllowed(path, user.organization?.disabledModules)) {
    return <div className="p-8 text-center">This module is disabled for your company.</div>;
  }
  return (
    <Suspense fallback={<LogoLoader fullScreen />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
