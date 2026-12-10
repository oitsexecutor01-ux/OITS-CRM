"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CAMPAIGN_CHANNELS, CAMPAIGN_STATUSES } from "@/lib/campaigns";

export type EditableCampaign = { id: string; name: string; date: string; channel: string; status: string; notes: string };

export function CampaignForm({ recordIds = [], campaign, onSaved, onClose }: { recordIds?: string[]; campaign?: EditableCampaign; onSaved?: () => void; onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  const inputClass = "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (submitting.current) return;
    submitting.current = true; setBusy(true); setError("");
    const form = new FormData(event.currentTarget);
    try {
      const res = await fetch(campaign ? `/api/campaigns/${encodeURIComponent(campaign.id)}` : "/api/campaigns", { method: campaign ? "PATCH" : "POST", signal: AbortSignal.timeout(90_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        name: form.get("name"), date: form.get("date"), channel: form.get("channel"), status: form.get("status"), notes: form.get("notes"), ...(campaign ? {} : { recordIds }),
      }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to create campaign.");
      if (campaign) onSaved?.(); else router.push(`/campaigns/${json.campaign.id}`);
      onClose();
    } catch (error) {
      setError(error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
        ? "The save response took too long. Check View campaigns before trying again; your campaign may already have been saved."
        : error instanceof Error ? error.message : "Unable to save campaign.");
    }
    finally { submitting.current = false; setBusy(false); }
  }
  return <dialog ref={dialog} aria-labelledby="campaign-form-title" onCancel={event => { if (busy) event.preventDefault(); else onClose(); }} className="fixed inset-0 m-auto max-h-[90dvh] w-[min(95vw,36rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/50">
    <form onSubmit={save} className="space-y-4">
      <div><h2 id="campaign-form-title" className="text-xl font-bold">{campaign ? "Edit campaign" : "Create campaign"}</h2><p className="mt-1 text-sm text-slate-500">{campaign ? "Update campaign details. The saved Data selection will stay the same." : !recordIds.length ? "Create your campaign, then add matching records from Data using Move to campaign." : `${recordIds.length} filtered Data records selected. This campaign will keep this selection; later search results will not be added automatically.`}</p></div>
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <fieldset disabled={busy} className="space-y-4">
        <label className="block text-sm font-semibold">Campaign name *<input name="name" defaultValue={campaign?.name} required minLength={2} maxLength={150} autoFocus placeholder="e.g. Doctors — December outreach" className={inputClass} /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-semibold">Campaign date *<input name="date" defaultValue={campaign?.date.slice(0, 10)} type="date" required className={inputClass} /></label>
          <label className="block text-sm font-semibold">Channel<select name="channel" defaultValue={campaign?.channel} className={inputClass}>{CAMPAIGN_CHANNELS.map(channel => <option key={channel} value={channel}>{channel.replaceAll("_", " ")}</option>)}</select></label>
        </div>
        <label className="block text-sm font-semibold">Status<select name="status" defaultValue={campaign?.status} className={inputClass}>{CAMPAIGN_STATUSES.map(status => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}</select></label>
        <label className="block text-sm font-semibold">Goal / notes<textarea name="notes" defaultValue={campaign?.notes} rows={3} maxLength={4000} className={inputClass} placeholder="What do you want to achieve with this campaign?" /></label>
      </fieldset>
      <p className="text-xs text-slate-500">Data stays available in Data. Your reporting managers can also view this campaign. This saves a campaign; messages are sent separately.</p>
      <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2 text-sm disabled:opacity-50">Cancel</button><button type="submit" disabled={busy} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : campaign ? "Save changes" : recordIds.length ? `Create campaign · ${recordIds.length} records` : "Create campaign"}</button></div>
    </form>
  </dialog>;
}
