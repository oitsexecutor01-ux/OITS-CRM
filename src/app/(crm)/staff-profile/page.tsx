import { Suspense } from "react";
import StaffProfileClient from "./StaffProfileClient";

export const metadata = {
  title: "Staff Profile · OITS CRM",
};

export default function StaffProfilePage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-500">Loading Staff Profile…</div>}>
      <StaffProfileClient />
    </Suspense>
  );
}
