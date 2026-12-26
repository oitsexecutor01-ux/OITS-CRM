"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";

export function TicketNotice() {
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/platform-admin/tickets?summary=1", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (active) setUnread(data.unread || 0);
      } catch { /* Keep the last count until the next refresh. */ }
    };
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);
  return <Link href="/platform-admin/tickets" className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-secondary" aria-label={`Tickets${unread ? `, ${unread} new` : ""}`}><Bell size={16} />Tickets{unread > 0 && <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">{unread}</span>}</Link>;
}
