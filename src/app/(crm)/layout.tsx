import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";

export default function CrmLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50" />}>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
