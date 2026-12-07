import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { LogoLoader } from "@/components/LogoLoader";

// AppShell verifies the session in the browser before mounting protected pages.
// Those pages are intentionally absent from the initial render, so instant
// navigation validation cannot inspect them until authentication has finished.
export const instant = false;

export default function CrmLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<LogoLoader fullScreen />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
