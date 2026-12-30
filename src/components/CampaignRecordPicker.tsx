"use client";

import { useEffect, useState } from "react";
import { CAMPAIGN_RECORD_LABELS, type CampaignRecordType } from "@/lib/campaigns";
import { matchesSearch } from "@/lib/search";
import { Modal } from "./Modal";
import { MoveToCampaign } from "./MoveToCampaign";
import { SearchBox } from "./SearchBox";

type RecordOption = { id: string; name: string; subtitle?: string | null; details: string; fields?: Record<string, string | null | undefined> };
type LoadResult = { records: RecordOption[]; error: string };

export function useCampaignRecords(type: CampaignRecordType, campaignId?: string, members = false) {
  const [result, setResult] = useState<LoadResult | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ type, ...(campaignId ? { campaignId } : {}), ...(members ? { members: "1" } : {}) });
    fetch(`/api/campaigns/records?${params}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load records.");
        if (!controller.signal.aborted) setResult({ records: data.records, error: "" });
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ records: [], error: error.message });
      });
    return () => controller.abort();
  }, [type, campaignId, members]);
  return result;
}

export function CampaignRecordPicker({ type, campaignId, onClose, onSaved }: {
  type: CampaignRecordType; campaignId?: string; onClose: () => void; onSaved?: () => void;
}) {
  const result = useCampaignRecords(type, campaignId);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [choosingCampaign, setChoosingCampaign] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const label = CAMPAIGN_RECORD_LABELS[type];
  const matches = result?.records.filter(record => matchesSearch(query, record.name, record.details)) ?? [];
  const pageSize = 25;
  const visible = matches.slice(page * pageSize, (page + 1) * pageSize);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!selected.length || busy) return;
    if (!campaignId) {
      setChoosingCampaign(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${encodeURIComponent(campaignId)}/members`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crmSelection: { type, ids: selected } }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to add records.");
      onSaved?.();
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to add records.");
    } finally {
      setBusy(false);
    }
  }

  if (choosingCampaign) return <MoveToCampaign recordIds={selected} recordType={type} onClose={onClose} />;
  return <Modal open title={`Select ${label.toLowerCase()} for campaign`} onClose={() => { if (!busy) onClose(); }}>
    <form onSubmit={submit} className="space-y-3">
      <SearchBox value={query} onChange={value => { setQuery(value); setPage(0); }} label={`Search ${label.toLowerCase()}`} />
      {(error || result?.error) && <p role="alert" className="text-sm text-rose-700">{error || result?.error}</p>}
      {!result && <p role="status" className="text-sm text-slate-500">Loading records…</p>}
      {result && !result.error && !matches.length && <p className="text-sm text-slate-500">No matching records.</p>}
      {visible.length > 0 && <ul className="max-h-64 divide-y overflow-y-auto rounded-xl border border-slate-200">
        {visible.map(record => (
          <li key={record.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
              <input type="checkbox" checked={selected.includes(record.id)} disabled={busy || (selected.length >= 1000 && !selected.includes(record.id))}
                onChange={event => {
                  const checked = event.target.checked;
                  setSelected(ids => checked ? [...ids, record.id] : ids.filter(id => id !== record.id));
                }} />
              <span><span className="block font-semibold">{record.name}</span><span className="block text-xs text-slate-500">{record.details}</span></span>
            </label>
          </li>
        ))}
      </ul>}
      {matches.length > pageSize && <div className="flex items-center justify-between text-xs">
        <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="underline disabled:opacity-40">Previous</button>
        <span>{page + 1} / {Math.ceil(matches.length / pageSize)}</span>
        <button type="button" disabled={(page + 1) * pageSize >= matches.length} onClick={() => setPage(page + 1)} className="underline disabled:opacity-40">Next</button>
      </div>}
      <div className="flex items-center justify-between gap-2">
        <span role="status" className="text-sm text-slate-600">{selected.length} selected</span>
        <button type="submit" disabled={!selected.length || busy} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {busy ? "Adding…" : campaignId ? "Add to campaign" : "Choose campaign"}
        </button>
      </div>
    </form>
  </Modal>;
}
