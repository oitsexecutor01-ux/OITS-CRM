"use client";

import { useEffect } from "react";
import Link from "next/link";
import { toast, ToastContainer } from "react-toastify";
import { planLimits, quotaLabels } from "@/lib/subscription-limits";

type UsageResource = Exclude<keyof typeof quotaLabels, "CampaignMember" | "audio" | "video">;

const PATH_RESOURCE_MAP: { prefix: string; resource: UsageResource }[] = [
  { prefix: "/api/users", resource: "User" },
  { prefix: "/api/data", resource: "DataRecord" },
  { prefix: "/api/bulk-import", resource: "DataRecord" },
  { prefix: "/api/campaigns", resource: "Campaign" },
  { prefix: "/api/leads", resource: "Lead" },
  { prefix: "/api/enquiries", resource: "Enquiry" },
  { prefix: "/api/clients", resource: "Client" },
  { prefix: "/api/follow-ups", resource: "FollowUp" },
  { prefix: "/api/tasks", resource: "StaffTask" },
];

const MILESTONES = [99, 75, 50, 25] as const;

function currentMilestone(used: number, max: number): number {
  if (used >= max) return 100;
  const pct = Math.floor((used / max) * 100);
  for (const m of MILESTONES) {
    if (pct >= m) return m;
  }
  return 0;
}

export function SubscriptionNotices({ canUpgrade }: { canUpgrade: boolean }) {
  useEffect(() => {
    const original = window.fetch;

    async function checkUsageToast(targetResource?: UsageResource) {
      try {
        const res = await original.call(window, "/api/subscription/usage", { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        const plan = data?.plan as string | undefined;
        const usage = data?.usage as Partial<Record<UsageResource, number>> | undefined;
        if (!plan || !usage || plan === "team") return;

        const limits = plan === "plus" ? planLimits.plus : planLimits.starter;
        const planLabel = plan === "plus" ? "Plus" : "Starter";
        const nextPlan = plan === "plus" ? "Team" : "Plus";

        const resourcesToCheck: UsageResource[] = targetResource
          ? [targetResource]
          : (Object.keys(limits) as (keyof typeof limits)[])
              .filter((k): k is UsageResource => k in usage);

        for (const resource of resourcesToCheck) {
          const used = usage[resource] ?? 0;
          const max = limits[resource];
          const remaining = Math.max(0, max - used);
          const pct = Math.min(100, Math.floor((used / max) * 100));
          const milestone = currentMilestone(used, max);
          const storageKey = `oits_quota_milestone_${plan}_${resource}`;
          const prevMilestone = Number(window.sessionStorage.getItem(storageKey) || "0");

          if (milestone === 0) {
            window.sessionStorage.removeItem(storageKey);
            continue;
          }

          if (milestone <= prevMilestone && !(remaining === 1 && targetResource === resource && prevMilestone < 99)) {
            continue;
          }

          window.sessionStorage.setItem(storageKey, String(milestone));

          const label = quotaLabels[resource];
          const isWarning = milestone >= 75 || remaining <= 1;
          const toastFn = isWarning ? toast.warning : toast.info;
          const message =
            remaining === 0
              ? `${planLabel} plan: ${used}/${max} ${label} used (100% — limit reached).`
              : remaining === 1
                ? `${planLabel} plan reminder: ${used}/${max} ${label} used — only 1 remaining!`
                : `${planLabel} plan (${pct}% used): ${used}/${max} ${label} used, ${remaining} remaining.`;

          toastFn(
            <div>
              <p>{message}</p>
              {canUpgrade ? (
                <Link className="mt-1.5 block font-semibold underline" href={`/subscription#${nextPlan.toLowerCase()}`}>
                  Upgrade to {nextPlan}
                </Link>
              ) : (
                <p className="mt-1 text-xs">Ask your company administrator to upgrade.</p>
              )}
            </div>,
            { toastId: `quota-${plan}-${resource}-${milestone}` }
          );
        }
      } catch {
        // Ignore background usage notification failures.
      }
    }

    // Check once on mount so existing 25/50/75/99% usage is surfaced.
    void checkUsageToast();

    const observe: typeof fetch = async (...args) => {
      const request = args[0];
      const url = new URL(request instanceof Request ? request.url : String(request), window.location.href);
      const isCrmApi = url.origin === window.location.origin && url.pathname.startsWith("/api/");
      const response = await original.apply(window, args);
      if (response.status === 402 && isCrmApi) {
        void response.clone().json().then(data => {
          if (data.code !== "SUBSCRIPTION_LIMIT" || !["Plus", "Team"].includes(data.nextPlan)) return;
          toast.warning(<div>{data.error}
            {canUpgrade ? <Link className="mt-2 block font-semibold underline" href={`/subscription#${data.nextPlan.toLowerCase()}`}>Go to {data.nextPlan}</Link>
              : <p className="mt-2">Ask your company administrator to upgrade.</p>}
          </div>, { toastId: data.error });
        }).catch(() => {});
      } else if (response.ok && isCrmApi) {
        const init = args[1];
        const method = (init?.method || (args[0] instanceof Request ? args[0].method : "GET")).toUpperCase();
        if (method === "POST" || method === "DELETE" || method === "PATCH") {
          const pathname = url.pathname;
          const matched = PATH_RESOURCE_MAP.find(entry => pathname.startsWith(entry.prefix));
          if (matched) {
            void checkUsageToast(matched.resource);
          }
        }
      }
      return response;
    };
    window.fetch = observe;
    return () => { if (window.fetch === observe) window.fetch = original; };
  }, [canUpgrade]);
  return <ToastContainer className="crm-toast-container" position="top-right" autoClose={6000} pauseOnHover closeOnClick={false} newestOnTop limit={4} theme="light" />;
}
