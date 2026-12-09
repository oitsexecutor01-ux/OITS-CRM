"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { BulkDataImportLink } from "./BulkDataImportLink";
import { ClientProfileForm } from "./ClientProfileForm";
import { useAuth } from "./AppShell";
import { hasUserPermission } from "@/lib/rbac";
import { DataRowActions, type ActionDataRecord } from "./DataRowActions";
import { DashboardCalendar } from "./DashboardCalendar";
import { DataRecordStatus, type DataStatus } from "./DataRecordStatus";
import { DataRecordRemark } from "./DataRecordRemark";
import { DataTableScroll } from "./DataTableScroll";
import { PageHelp } from "@/components/PageHelp";
import { CampaignActions } from "./CampaignActions";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import { downloadDataRecords } from "@/lib/data-export";
import { profileContacts, primaryProfileContact } from "@/lib/profile-contact";

type CampaignData = {
  campaign: { id: string; name: string; date: string; channel: string; status: string; notes: string; owner: { name: string } };
  records: (ActionDataRecord & { payload: ActionDataRecord["payload"] & { status?: DataStatus } })[];
};

export function CampaignDetail({ id }: { id: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<CampaignData | null>(null);
  const [contactChoices, setContactChoices] = useState<Record<string, number>>({});
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useLiveRefresh(["campaigns", "data", "imports", "companies", "contacts", "team"], () => setRetry(value => value + 1));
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
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-semibold text-indigo-700">{records.length} campaign Data records</p><div className="flex flex-wrap items-center gap-2">{user && hasUserPermission(user, "leads:write") && <ClientProfileForm destination="data" campaignId={id} onSaved={() => setRetry(value => value + 1)} />}<BulkDataImportLink campaignId={id} /><CampaignActions campaign={campaign} onSaved={() => setRetry(value => value + 1)} onDeleted={() => router.push("/campaigns")} /></div></div>
    </section>
    <div className="flex flex-wrap items-center gap-3"><input aria-label="Search campaign data" type="search" placeholder="Search within this campaign…" value={search} onChange={event => setSearch(event.target.value)} className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" /><button type="button" disabled={!filtered.length} onClick={() => downloadDataRecords(filtered, `campaign-${id}.csv`)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 disabled:opacity-50"><Download className="h-4 w-4" />Download data ({filtered.length})</button></div>
    <p className="text-sm text-slate-500">Showing {filtered.length} of {records.length} records saved to this campaign.</p>
    {!records.length && <Link href="/data" className="inline-flex rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Add records from Data →</Link>}
    <DataTableScroll><table className="w-full min-w-[1300px] text-left text-sm">
      <thead className="bg-slate-50 text-xs text-slate-500"><tr>{["Company", "Industry / City", "Contact details", "Service / Notes", "Status", "Remark", "Owner", "Actions"].map(label => <th key={label} className="px-4 py-3">{label}</th>)}</tr></thead>
      <tbody className="divide-y divide-slate-100">{filtered.map(record => {
        const people = profileContacts(record.payload);
        const contactIndex = contactChoices[record.id] ?? record.payload.primaryContactIndex ?? 0;
        const contact = people[contactIndex] || primaryProfileContact(record.payload);
        return <tr key={record.id} className="align-top">
        <td className="min-w-44 px-4 py-4 font-semibold text-slate-900">{record.company.name}{record.company.website && <p className="mt-1 break-all text-xs font-normal text-slate-500">{record.company.website}</p>}</td>
        <td className="min-w-36 px-4 py-4 text-slate-600">{[record.company.industry, record.company.city].filter(Boolean).join(" · ") || "—"}</td>
        <td className="min-w-60 space-y-3 px-4 py-4">
          {people.length > 1 && <label className="block text-xs font-semibold text-slate-600">Contact actions · {people.length} people<select aria-label={`Contact actions for ${record.company.name}`} value={contactIndex} onChange={event => setContactChoices(current => ({ ...current, [record.id]: Number(event.target.value) }))} className="mt-1 w-full rounded-lg border border-slate-200 bg-white p-2 text-xs font-normal">{people.map((person, index) => <option key={index} value={index}>{person.name}{person.jobTitle ? ` · ${person.jobTitle}` : ""}{index === (record.payload.primaryContactIndex ?? 0) ? " · Primary" : ""}</option>)}</select></label>}
          <p className="font-semibold">{contact?.name || "—"}{contact?.jobTitle ? ` · ${contact.jobTitle}` : ""}</p>
          <p className="whitespace-pre-wrap break-all text-xs text-slate-600">{[contact?.phone, contact?.whatsappNumber && `WhatsApp: ${contact.whatsappNumber}`, contact?.email].filter(Boolean).join("\n") || "No contact details saved"}</p>
        </td>
        <td className="min-w-44 px-4 py-4"><p>{record.payload.service || "—"}</p>{record.payload.agreedScope && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">{record.payload.agreedScope}</p>}</td>
        <td className="px-4 py-4"><DataRecordStatus id={record.id} companyName={record.company.name} value={record.payload.status ?? null} canManage={record.canManage} onSaved={() => setRetry(value => value + 1)} /></td>
        <td className="px-4 py-4"><DataRecordRemark id={record.id} companyName={record.company.name} value={record.payload.remark ?? ""} canManage={record.canManage} onSaved={() => setRetry(value => value + 1)} /></td>
        <td className="px-4 py-4 text-xs text-slate-500">{record.owner.name}</td>
        <td className="w-80 min-w-80 px-4 py-4"><DataRowActions campaignId={id} record={record} contact={contact} onChanged={() => setRetry(value => value + 1)} /></td>
      </tr>; })}{!filtered.length && <tr><td colSpan={8} className="p-10 text-center text-slate-500">No matching campaign data.</td></tr>}</tbody>
    </table></DataTableScroll>
    <DashboardCalendar key={id} campaignId={id} />
  </div>;
}
