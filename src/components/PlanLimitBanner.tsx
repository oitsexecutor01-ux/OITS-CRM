"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AppShell";
import { planLimits, quotaLabels } from "@/lib/subscription-limits";

export type UsageResource = Exclude<keyof typeof quotaLabels, "CampaignMember" | "audio" | "video">;

export function usePlanLimit(resource: UsageResource, localCount?: number) {
  const { user } = useAuth();
  const plan = user?.organization?.subscriptionPlan ?? "starter";
  const [serverUsed, setServerUsed] = useState<number | null>(null);

  const refreshUsage = useCallback(async () => {
    try {
      const res = await fetch("/api/subscription/usage", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data?.usage?.[resource] === "number") {
        setServerUsed(data.usage[resource]);
      }
    } catch {
      // Non-blocking UI hint; server triggers still enforce limits.
    }
  }, [resource]);

  useEffect(() => {
    void Promise.resolve().then(() => refreshUsage());
    const onUpdate = () => { void refreshUsage(); };
    window.addEventListener("oits:workspace-updated", onUpdate);
    return () => window.removeEventListener("oits:workspace-updated", onUpdate);
  }, [refreshUsage]);

  const max = plan === "team" ? null : plan === "plus" ? planLimits.plus[resource] : planLimits.starter[resource];
  const used = serverUsed ?? localCount ?? 0;
  const atLimit = max !== null && used >= max;
  const nextPlan = plan === "plus" ? "Team" : "Plus";
  const planLabel = plan === "plus" ? "Plus" : "Starter";

  return {
    plan,
    planLabel,
    nextPlan,
    max,
    used,
    atLimit,
    limitTitle: atLimit ? `${planLabel} plan allows up to ${max} ${quotaLabels[resource]}. Upgrade to ${nextPlan} to add more.` : undefined,
    refreshUsage,
  };
}

export function PlanLimitBanner({
  resource,
  planLabel,
  nextPlan,
  max,
  used,
  atLimit,
}: {
  resource: UsageResource;
  planLabel: string;
  nextPlan: string;
  max: number | null;
  used: number;
  atLimit: boolean;
}) {
  if (!atLimit || max === null) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <span>
        {planLabel} plan limit reached ({used}/{max} {quotaLabels[resource]}). Upgrade to {nextPlan} to add more.
      </span>
      <Link href="/subscription" className="font-semibold underline">
        Upgrade plan
      </Link>
    </div>
  );
}

const ALL_RESOURCES: UsageResource[] = ["User", "DataRecord", "Campaign", "Lead", "Enquiry", "Client", "FollowUp", "StaffTask"];

export function DashboardPlanLimitsWarning() {
  const { user } = useAuth();
  const plan = user?.organization?.subscriptionPlan ?? "starter";
  const [usage, setUsage] = useState<Partial<Record<UsageResource, number>>>({});

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/subscription/usage", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.usage) setUsage(data.usage);
    } catch {
      // Non-blocking dashboard warning.
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => refresh());
    const onUpdate = () => { void refresh(); };
    window.addEventListener("oits:workspace-updated", onUpdate);
    return () => window.removeEventListener("oits:workspace-updated", onUpdate);
  }, [refresh]);

  if (plan === "team") return null;
  const limits = plan === "plus" ? planLimits.plus : planLimits.starter;
  const planLabel = plan === "plus" ? "Plus" : "Starter";
  const nextPlan = plan === "plus" ? "Team" : "Plus";

  const reached = ALL_RESOURCES
    .map(resource => ({ resource, used: usage[resource] ?? 0, max: limits[resource] }))
    .filter(item => item.used >= item.max);

  if (reached.length === 0) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <span>
        <strong>{planLabel} plan limit reached:</strong>{" "}
        {reached.map(item => `${quotaLabels[item.resource]} (${item.used}/${item.max})`).join(", ")}. Upgrade to {nextPlan} for more capacity.
      </span>
      <Link href="/subscription" className="font-semibold underline">
        Upgrade plan
      </Link>
    </div>
  );
}
