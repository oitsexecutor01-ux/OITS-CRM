"use client";

import { PageHelp } from "@/components/PageHelp";
import { CampaignActions } from "./CampaignActions";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { downloadDataRecords, type ExportDataRow } from "@/lib/data-export";
import { profileContacts } from "@/lib/profile-contact";

type CampaignData = {
  campaign: { id: string; name: string; date: string; channel: string; status: string; notes: string; owner: { name: string } };
  records: ExportDataRow[];
};

export function CampaignDetail({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<CampaignData | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/campaigns/${encodeURIComponent(id)}`, { signal: controller.signal }).then(async res => {
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load campaign.");
      setData(json); setError("");
    }).catch(error => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [id, retry]);
  if (error) return <div className="space-y-4"><Link href="/campaigns" className="text-sm font-semibold text-indigo-600">← Campaigns</Link><p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{error} <button type="button" onClick={() => setRetry(value => value + 1)} className="underline">Retry</button></p></div>;
  if (!data) return <p className="text-sm text-slate-500">Loading campaign…</p>;
  const { campaign, records } = data;
  const query = search.trim().toLowerCase();
  const filtered = records.filter(record => [record.company.name, record.company.industry, record.company.city, record.company.website, record.payload.service, record.payload.agreedScope, record.owner.name, ...profileContacts(record.payload).flatMap(person => [person.name, person.jobTitle, person.phone, person.whatsappNumber, person.email])].join(" ").toLowerCase().includes(query));
  return <div className="space-y-6">
    <Link href="/campaigns" className="text-sm font-semibold text-indigo-600">← Campaigns</Link>
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><h1 className="break-words text-2xl font-bold text-slate-900">{campaign.name}<PageHelp page="campaign-detail" /></h1><span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">{campaign.status.replaceAll("_", " ")}</span></div>
      <p className="text-sm text-slate-600">{campaign.date.slice(0, 10).split("-").reverse().join("/")} · {campaign.channel.replaceAll("_", " ")} · Created by {campaign.owner.name}</p>
      {campaign.notes && <p className="whitespace-pre-wrap text-sm text-slate-600">{campaign.notes}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-semibold text-indigo-700">{records.length} campaign Data records</p><CampaignActions campaign={campaign} onSaved={() => setRetry(value => value + 1)} onDeleted={() => router.push("/campaigns")} /></div>
    </section>
    <div className="flex flex-wrap items-center gap-3"><input aria-label="Search campaign data" type="search" placeholder="Search within this campaign…" value={search} onChange={event => setSearch(event.target.value)} className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /><button type="button" disabled={!filtered.length} onClick={() => downloadDataRecords(filtered, `campaign-${id}.csv`)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 disabled:opacity-50"><Download className="h-4 w-4" />Download data ({filtered.length})</button></div>
    <p className="text-sm text-slate-500">Showing {filtered.length} of {records.length} records saved to this campaign.</p>
    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white"><table className="w-full text-left text-sm">
      <thead className="bg-slate-50 text-xs text-slate-500"><tr>{["Company", "Industry / City", "Contact details", "Service / Notes", "Owner"].map(label => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{filtered.map(record => <tr key={record.id} className="align-top">
        <td className="min-w-44 px-4 py-4 font-semibold text-slate-900">{record.company.name}{record.company.website && <p className="mt-1 break-all text-xs font-normal text-slate-500">{record.company.website}</p>}</td>
        <td className="min-w-36 px-4 py-4 text-slate-600">{[record.company.industry, record.company.city].filter(Boolean).join(" · ") || "—"}</td>
        <td className="min-w-60 space-y-3 px-4 py-4">{profileContacts(record.payload).map((person, index) => <div key={index} className="space-y-1"><p className="font-semibold">{person.name}{person.jobTitle ? ` · ${person.jobTitle}` : ""}</p><p className="whitespace-pre-wrap text-xs text-slate-600">{[person.phone, person.whatsappNumber && `WhatsApp: ${person.whatsappNumber}`, person.email].filter(Boolean).join("\n") || "No contact details saved"}</p></div>)}{!profileContacts(record.payload).length && "—"}</td>
        <td className="min-w-44 px-4 py-4"><p>{record.payload.service || "—"}</p>{record.payload.agreedScope && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">{record.payload.agreedScope}</p>}</td>
        <td className="px-4 py-4 text-xs text-slate-500">{record.owner.name}</td>
      </tr>)}{!filtered.length && <tr><td colSpan={5} className="p-10 text-center text-slate-500">No matching campaign data.</td></tr>}</tbody>
    </table></div>
  </div>;
}
