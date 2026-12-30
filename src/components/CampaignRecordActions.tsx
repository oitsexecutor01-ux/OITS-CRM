"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { useAuth } from "./AppShell";
import { CampaignRecordPicker, useCampaignRecords } from "./CampaignRecordPicker";
import { campaignAllowsRecordType, CAMPAIGN_RECORD_LABELS, CAMPAIGN_RECORD_PERMISSIONS, CAMPAIGN_RECORD_TYPES, type CampaignRecordType } from "@/lib/campaigns";
import { CampaignRecordCardFrame } from "./CampaignRecordCardFrame";
import { SearchBox } from "./SearchBox";
import { matchesSearch } from "@/lib/search";
import { csvRows, downloadCsv } from "@/lib/data-export";
import { hasUserPermission } from "@/lib/rbac";

const button = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700";

export function AddPageRecordsToCampaign({ type }: { type: CampaignRecordType }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!user || !hasUserPermission(user, "leads:write") || !hasUserPermission(user, CAMPAIGN_RECORD_PERMISSIONS[type])) return null;
  return <>
    <button type="button" className={button} onClick={() => setOpen(true)}>Add to campaign</button>
    {open && <CampaignRecordPicker type={type} onClose={() => setOpen(false)} />}
  </>;
}

function CampaignRecordList({ campaignId, type }: { campaignId: string; type: CampaignRecordType }) {
  const [search, setSearch] = useState("");
  const result = useCampaignRecords(type, campaignId, true);
  if (!result) return <p role="status" className="text-sm text-slate-500">Loading records…</p>;
  if (result.error) return <p role="alert" className="text-sm text-rose-700">{result.error}</p>;
  const label = CAMPAIGN_RECORD_LABELS[type];
  const filtered = result.records.filter(record => matchesSearch(search, record.name, record.details));
  function exportRecords() {
    const columns = [...new Set(filtered.flatMap(record => Object.keys(record.fields ?? {})))];
    const rows = filtered.map(record => [record.name, ...columns.map(column => record.fields?.[column])]);
    downloadCsv(csvRows([["Name", ...columns], ...rows]), `campaign-${campaignId}-${type}.csv`);
  }

  return <>
    <div className="flex flex-wrap items-center gap-3">
      <SearchBox className="flex-1" value={search} onChange={setSearch} label={`Search campaign ${label.toLowerCase()}`} placeholder="Search within this campaign…" />
      <button type="button" disabled={!filtered.length} onClick={exportRecords} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 disabled:opacity-50">
        <Download className="h-4 w-4" /> Download data ({filtered.length})
      </button>
    </div>
    <p className="text-sm text-slate-500">Showing {filtered.length} of {result.records.length} {label.toLowerCase()}.</p>
    {filtered.length ? <ul className="space-y-3" aria-label={label}>
      {filtered.map(record => <CampaignRecordCardFrame key={record.id} title={record.name} subtitle={record.subtitle ?? record.details}>
        <dl className="grid grid-cols-2 gap-4 border-t border-slate-100 px-4 py-4 text-sm sm:px-5 lg:grid-cols-3">
          {Object.entries(record.fields ?? {}).filter(([, value]) => Boolean(value)).map(([name, value]) => <div key={name} className="min-w-0">
            <dt className="mb-1 text-xs font-semibold text-slate-500">{name}</dt>
            <dd className="wrap-break-word text-slate-800">{value}</dd>
          </div>)}
        </dl>
      </CampaignRecordCardFrame>)}
    </ul> : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">No matching {label.toLowerCase()}.</p>}
  </>;
}

export function CampaignRecordActions({ campaignId, source }: { campaignId: string; source?: string | null }) {
  const { user } = useAuth();
  const [active, setActive] = useState<CampaignRecordType>("lead");
  const [open, setOpen] = useState(false);
  const [revision, setRevision] = useState(0);
  if (!user) return null;
  const types = CAMPAIGN_RECORD_TYPES.filter(type => campaignAllowsRecordType(source, type) && hasUserPermission(user, CAMPAIGN_RECORD_PERMISSIONS[type]));
  const type = types.includes(active) ? active : types[0];
  if (!type) return null;
  return <section className="space-y-3" aria-label="Campaign CRM records">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap gap-2" aria-label="Record type">
        {types.map(option => <button type="button" key={option} aria-pressed={type === option}
          className={`${button} ${type === option ? "bg-indigo-50" : ""}`} onClick={() => setActive(option)}>{CAMPAIGN_RECORD_LABELS[option]}</button>)}
      </div>
      {hasUserPermission(user, "leads:write") && <button type="button" className={button} onClick={() => setOpen(true)}>
        Add {CAMPAIGN_RECORD_LABELS[type].toLowerCase()}
      </button>}
    </div>
    <CampaignRecordList key={`${campaignId}:${type}:${revision}`} campaignId={campaignId} type={type} />
    {open && <CampaignRecordPicker type={type} campaignId={campaignId} onClose={() => setOpen(false)} onSaved={() => setRevision(value => value + 1)} />}
  </section>;
}
