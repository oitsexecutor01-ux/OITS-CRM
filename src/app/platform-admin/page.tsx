import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPlatformAdmin } from "@/lib/platform-admin-auth";
import { PlatformAdminPanel } from "./PlatformAdminPanel";

async function ProtectedPanel() {
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/platform-admin/login");
  return <PlatformAdminPanel email={admin.email} />;
}
export default function PlatformAdminPage() {
  return <Suspense fallback={<p className="p-8">Loading Platform Admin…</p>}><ProtectedPanel /></Suspense>;
}
