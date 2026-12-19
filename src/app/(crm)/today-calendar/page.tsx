import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DashboardCalendar } from "@/components/DashboardCalendar";

export const instant = false;

export default function TodayCalendarPage() {
  return <div className="space-y-3">
    <Link href="/" className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700">
      <ArrowLeft size={16} /> Back to Dashboard
    </Link>
    <DashboardCalendar dayView allowViewSwitch />
  </div>;
}
