"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "./Modal";
import { CampaignForm } from "./CampaignForm";

export function MoveToCampaign({ recordIds, onClose }: { recordIds: string[]; onClose: () => void }) {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<{ id: string; name: string; date: string }[]>([]);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/campaigns", { signal: controller.signal }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load campaigns.");
      setCampaigns(data.campaigns); setError("");
    }).catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry]);
  async function move(event: React.FormEvent) {
    event.preventDefault(); if (busy || !selected) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/campaigns/${encodeURIComponent(selected)}/members`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ recordIds }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to move records to campaign.");
      router.push(`/campaigns/${selected}`); onClose();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to move records."); }
    finally { setBusy(false); }
  }
  if (creating) return <CampaignForm recordIds={recordIds} onClose={onClose} />;
  return <Modal open onClose={() => { if (!busy) onClose(); }} title="Move to campaign" subtitle={`${recordIds.length} matching Data records selected across all result pages.`}>
    <form onSubmit={move} className="space-y-4">
      <input type="search" aria-label="Find campaign" placeholder="Find campaign…" value={search} onChange={event => setSearch(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm" />
      <label className="block text-sm font-semibold">Campaign<select required disabled={loading || busy} value={selected} onChange={event => setSelected(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
        <option value="">{loading ? "Loading campaigns…" : "Choose a campaign"}</option>
        {campaigns.filter(campaign => campaign.id === selected || campaign.name.toLowerCase().includes(search.trim().toLowerCase())).map(campaign => <option key={campaign.id} value={campaign.id}>{campaign.name} · {campaign.date.slice(0, 10)}</option>)}
      </select></label>
      {!loading && !campaigns.length && <p className="text-sm text-slate-500">Create a campaign to organise these records.</p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error} <button type="button" disabled={busy} onClick={() => setRetry(value => value + 1)} className="underline">Reload campaigns</button></p>}
      <p className="text-xs text-slate-500">Only these selected records are added. Existing campaign records are kept and duplicates are skipped. Original records stay available in Data.</p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={busy} onClick={() => setCreating(true)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Create campaign</button>
        <button type="button" disabled={busy} onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Cancel</button>
        <button type="submit" disabled={loading || busy || !selected} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Moving…" : "Move to campaign"}</button>
      </div>
    </form>
  </Modal>;
}
