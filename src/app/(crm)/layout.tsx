import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { LogoLoader } from "@/components/LogoLoader";

export default function CrmLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<LogoLoader fullScreen />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
