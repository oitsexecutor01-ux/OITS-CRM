"use client";

import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";

import { useState } from "react";
import {
  Phone,
  MessageSquare,
  Mail,
  Calendar,
  FileText,
  ArrowRightLeft,
  Plus,
} from "lucide-react";
import { ACTIVITY_TYPES, formatDateTime } from "@/lib/utils";

export interface ActivityItem {
  id: string;
  type: "CALL" | "WHATSAPP" | "EMAIL" | "MEETING" | "NOTE" | "STAGE_CHANGE";
  summary: string;
  outcome?: string | null;
  fromStage?: string | null;
  toStage?: string | null;
  occurredAt: string;
  staff: { id: string; name: string; role: string };
  contact?: { id: string; name: string } | null;
  enquiry?: { id: string; title: string } | null;
}

const ICON_MAP = {
  CALL: Phone,
  WHATSAPP: MessageSquare,
  EMAIL: Mail,
  MEETING: Calendar,
  NOTE: FileText,
  STAGE_CHANGE: ArrowRightLeft,
};

const COLOR_MAP = {
  CALL: "bg-sky-50 text-sky-600 border-sky-200",
  WHATSAPP: "bg-emerald-50 text-emerald-600 border-emerald-200",
  EMAIL: "bg-indigo-50 text-indigo-600 border-indigo-200",
  MEETING: "bg-violet-50 text-violet-600 border-violet-200",
  NOTE: "bg-amber-50 text-amber-600 border-amber-200",
  STAGE_CHANGE: "bg-slate-100 text-slate-700 border-slate-200",
};

interface ActivityTimelineProps {
  activities: ActivityItem[];
  companyId?: string;
  leadId?: string;
  enquiryId?: string;
  clientId?: string;
  contacts?: { id: string; name: string }[];
  onActivityAdded?: () => void;
  canWrite?: boolean;
}

export function ActivityTimeline({
  activities,
  companyId,
  leadId,
  enquiryId,
  clientId,
  contacts = [],
  onActivityAdded,
  canWrite = true,
}: ActivityTimelineProps) {
  const [search, setSearch] = useState("");
  const [type, setType] = useState<"CALL" | "WHATSAPP" | "EMAIL" | "MEETING" | "NOTE">("CALL");
  const [summary, setSummary] = useState("");
  const [outcome, setOutcome] = useState("");
  const [contactId, setContactId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          summary: summary.trim(),
          outcome: outcome.trim() || null,
          companyId: companyId || null,
          leadId: leadId || null,
          enquiryId: enquiryId || null,
          clientId: clientId || null,
          contactId: contactId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to log activity.");
        return;
      }
      setSummary("");
      setOutcome("");
      setContactId("");
      onActivityAdded?.();
    } catch {
      setError("Network error while logging activity.");
    } finally {
      setSubmitting(false);
    }
  };

  const visibleActivities = activities.filter(activity => matchesSearch(search, activity.type, activity.summary, activity.outcome, activity.fromStage, activity.toStage, activity.staff.name, activity.contact?.name, activity.enquiry?.title, formatDateTime(activity.occurredAt)));
  return (
    <div className="space-y-5">
      {canWrite && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            {ACTIVITY_TYPES.filter((t) => t.key !== "STAGE_CHANGE").map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setType(item.key as typeof type)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition border ${
                  type === item.key
                    ? "bg-indigo-600 text-white border-indigo-600 shadow-xs"
                    : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <textarea
                rows={2}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Log call notes, WhatsApp message, meeting summary..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <input
              type="text"
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              placeholder="Outcome / Next step (optional)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
            {contacts.length > 0 ? (
              <select
                value={contactId}
                onChange={(e) => setContactId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Related contact (optional)</option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            ) : (
              <div className="hidden sm:block" />
            )}
          </div>

          {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || !summary.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
            >
              <Plus className="h-3.5 w-3.5" />
              {submitting ? "Logging..." : "Log Activity"}
            </button>
          </div>
        </form>
      )}

      <SearchBox value={search} onChange={setSearch} label="Search activity history" placeholder="Notes, outcome, activity type, contact or staff…" />

      {visibleActivities.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-sm text-slate-500">
          {search ? "No activities match your search." : "No activities recorded yet."}
        </div>
      ) : (
        <div className="space-y-3">
          {visibleActivities.map((activity) => {
            const Icon = ICON_MAP[activity.type] || FileText;
            const colorClass = COLOR_MAP[activity.type] || COLOR_MAP.NOTE;
            return (
              <div
                key={activity.id}
                className="flex gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs"
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${colorClass}`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                        {activity.type.replace("_", " ")}
                      </span>
                      <span className="text-xs text-slate-400">•</span>
                      <span className="text-xs font-medium text-slate-600">
                        {activity.staff.name}
                      </span>
                      {activity.contact && (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          with {activity.contact.name}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-slate-400">
                      {formatDateTime(activity.occurredAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-slate-800 whitespace-pre-wrap">
                    {activity.summary}
                  </p>
                  {activity.outcome && (
                    <p className="mt-1 text-xs font-medium text-emerald-700">
                      Outcome: {activity.outcome}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
