import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPlatformAdmin } from "@/lib/platform-admin-auth";
import { TicketsPanel } from "./TicketsPanel";

async function ProtectedTickets() {
  const admin = await getPlatformAdmin();
  if (!admin) redirect("/platform-admin/login");
  return <TicketsPanel email={admin.email} />;
}

export default function TicketsPage() {
  return <Suspense fallback={<p className="p-8">Loading tickets…</p>}><ProtectedTickets /></Suspense>;
}
