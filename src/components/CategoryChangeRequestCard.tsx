"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Clock, Send, ShieldAlert } from "lucide-react";
import { useAuth } from "@/components/AppShell";
import { BUSINESS_CATEGORY_PRESETS, displayBusinessCategory } from "@/lib/business-categories";
import { isLeadership } from "@/lib/organization";

type ChangeRequest = {
  id: string;
  currentCategory: string;
  requestedCategory: string;
  reason: string;
  status: string;
  createdAt: string;
};

export function CategoryChangeRequestCard() {
  const { user } = useAuth();
  const allowed = !!user && (user.isOwner || isLeadership(user));
  const [currentCategory, setCurrentCategory] = useState("");
  const [approved, setApproved] = useState(false);
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [requestedCategory, setRequestedCategory] = useState<string>(BUSINESS_CATEGORY_PRESETS[0].id);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/onboarding/category-request", { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Unable to load category status.");
    setCurrentCategory(data.currentCategory || "");
    setApproved(!!data.categoryChangeApproved);
    setRequests(data.requests || []);
  }, []);

  useEffect(() => {
    if (!allowed) return;
    let cancelled = false;
    void (async () => {
      try {
        await load();
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Unable to load category status.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [allowed, load]);

  if (!allowed) return null;

  const pendingRequest = requests.find((r) => r.status === "PENDING");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/onboarding/category-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestedCategory, reason }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to submit request.");
      setReason("");
      setNotice("Request sent to OITS CRM Admin. You can change your category once approved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to submit request.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="space-y-4 rounded-3xl border border-slate-200 bg-white p-5 sm:p-8" aria-labelledby="category-change-heading">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="category-change-heading" className="text-lg font-semibold text-slate-900">
            Business Category Change
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Current category: <strong className="text-slate-900">{displayBusinessCategory(currentCategory)}</strong>. Changing your business category (Step 1 → 2 → 3) requires OITS CRM Admin approval.
          </p>
        </div>
      </div>

      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}

      {loading ? (
        <p className="text-sm text-slate-500">Checking category status…</p>
      ) : approved ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-start gap-2.5 text-sm text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold">Category change approved by OITS CRM Admin</p>
              <p className="text-xs text-emerald-800">You can now run the full workspace setup (Step 1 → Step 2 → Step 3).</p>
            </div>
          </div>
          <Link
            href="/onboarding"
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Change Business Category
          </Link>
        </div>
      ) : pendingRequest ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-semibold">Pending OITS CRM Admin Approval</p>
            <p className="mt-0.5 text-xs text-amber-800">
              Requested: <strong>{displayBusinessCategory(pendingRequest.requestedCategory)}</strong>
              {pendingRequest.reason ? ` · "${pendingRequest.reason}"` : ""}
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-xs font-medium text-slate-700">
            Requested Category
            <select
              value={requestedCategory}
              onChange={(e) => setRequestedCategory(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            >
              {BUSINESS_CATEGORY_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-medium text-slate-700">
            Reason (optional)
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why do you need to switch?"
              maxLength={500}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
              {submitting ? "Sending…" : "Request Category Change"}
            </button>
          </div>
        </form>
      )}

      {requests.length > 0 && !pendingRequest && !approved && (
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <ShieldAlert className="h-3.5 w-3.5" />
          Last request ({displayBusinessCategory(requests[0].requestedCategory)}): {requests[0].status}
        </p>
      )}
    </section>
  );
}
