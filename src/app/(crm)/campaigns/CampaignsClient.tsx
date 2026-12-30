"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { CampaignForm } from "@/components/CampaignForm";
import { campaignRecordCountLabel, campaignSourceLabel } from "@/lib/campaigns";
import { useAuth } from "@/components/AppShell";
import { hasUserPermission } from "@/lib/rbac";
import { PageHelp } from "@/components/PageHelp";
import { CampaignActions } from "@/components/CampaignActions";
import { BulkDataImportLink } from "@/components/BulkDataImportLink";
import { PlanLimitBanner, usePlanLimit } from "@/components/PlanLimitBanner";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Megaphone, Users } from "lucide-react";

type Campaign = {
  id: string; name: string; source?: string | null; date: string; channel: string; status: string; notes: string;
  owner: { name: string }; _count: { members: number; crmRecords: number };
};

export default function CampaignsClient() {
  const { user } = useAuth();
  const [creating, setCreating] = useState(false);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const limit = usePlanLimit("Campaign");
  useLiveRefresh(["campaigns", "data", "imports", "team"], () => { setRetry(value => value + 1); void limit.refreshUsage(); });
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/campaigns", { signal: controller.signal, cache: "no-store" }).then(async res => {
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load campaigns.");
      setCampaigns(json.campaigns); setError("");
    }).catch(error => { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Unable to load campaigns."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);
  const filtered = campaigns.filter(campaign => [campaign.name, campaign.notes, campaign.channel, campaign.status, campaign.owner.name, campaignSourceLabel(campaign.source), campaign.date.slice(0, 10)].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="space-y-6">
    {creating && <CampaignForm onClose={() => setCreating(false)} />}
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold text-slate-900">Campaigns<PageHelp page="campaigns" /></h1><p className="text-sm text-slate-500">Plan outreach using the records saved to each campaign.</p></div>{user && hasUserPermission(user, "leads:write") && <button type="button" disabled={limit.atLimit} title={limit.limitTitle} onClick={() => setCreating(true)} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">Create campaign</button>}</div>
    <PlanLimitBanner {...limit} resource="Campaign" />
    <input type="search" aria-label="Search campaigns" placeholder="Search campaign, date, channel, status, source or owner…" value={search} onChange={event => setSearch(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" />
    {error ? <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{error} <button type="button" onClick={() => { setLoading(true); setRetry(value => value + 1); }} className="font-semibold underline">Retry</button></p> : loading ? <p className="text-sm text-slate-500">Loading campaigns…</p> : <>
      <p className="text-sm text-slate-500">{filtered.length} campaigns</p>
      {!filtered.length && <p className="rounded-2xl border border-dashed p-10 text-center text-sm text-slate-500">{search ? "No matching campaigns." : "No campaigns yet. Choose Create campaign, then open it to add records."}</p>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{filtered.map(campaign => {
        const source = campaignSourceLabel(campaign.source);
        return <article key={campaign.id} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 hover:border-indigo-300">
        <Link href={`/campaigns/${campaign.id}`} className="block space-y-3">
        <div className="flex items-start justify-between gap-3"><Megaphone className="h-6 w-6 text-indigo-600" /><span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{campaign.status.replaceAll("_", " ")}</span></div>
        <h2 className="break-words text-lg font-bold text-slate-900">{campaign.name}</h2>
        {source && <p className="text-sm font-semibold text-indigo-700">Created from {source}</p>}
        <p className="flex items-center gap-2 text-sm text-slate-600"><CalendarDays className="h-4 w-4" />{campaign.date.slice(0, 10).split("-").reverse().join("/")} · {campaign.channel.replaceAll("_", " ")}</p>
        <p className="flex items-center gap-2 text-sm font-semibold text-indigo-700"><Users className="h-4 w-4" />{campaignRecordCountLabel(campaign._count.members + campaign._count.crmRecords)}</p>
        {campaign.notes && <p className="line-clamp-3 whitespace-pre-wrap text-sm text-slate-500">{campaign.notes}</p>}
        <p className="text-xs text-slate-500">Created by {campaign.owner.name}</p>
        </Link>
        <div className="flex flex-wrap items-start gap-2">
          <BulkDataImportLink campaignId={campaign.id} />
          <CampaignActions campaign={campaign} onSaved={() => setRetry(value => value + 1)} onDeleted={() => setCampaigns(current => current.filter(row => row.id !== campaign.id))} />
        </div>
      </article>; })}</div>
    </>}
  </div>;
}
