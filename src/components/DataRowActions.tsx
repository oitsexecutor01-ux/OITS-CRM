"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MessageSquare, Mail } from "lucide-react";
import { DataRecordCall, type DataLastCall } from "./DataRecordCall";
import { DataRecordActions } from "./DataRecordActions";
import { DataShareToChat } from "./DataShareToChat";
import { WorkflowActions } from "./WorkflowActions";
import { normalizePhone } from "@/lib/validators";
import type { ExportDataRow } from "@/lib/data-export";
import type { ProfileContact } from "@/lib/profile-contact";

export type ActionDataRecord = ExportDataRow & {
  company: ExportDataRow["company"] & { industry: string | null; city: string | null };
  canManage: boolean; leadId: string | null; lead: { id: string } | null;
  payload: ExportDataRow["payload"] & { lastCall?: DataLastCall };
};

export function DataRowActions({ record, contact, onChanged, onMoveToCampaign, campaignId }: {
  record: ActionDataRecord; contact: ProfileContact | null; onChanged: () => void; onMoveToCampaign?: () => void; campaignId?: string;
}) {
  const router = useRouter();
  const movePending = useRef(false);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState("");
  const phone = normalizePhone(contact?.phone || contact?.whatsappNumber);
  const whatsapp = normalizePhone(contact?.whatsappNumber || contact?.phone);
  const canCall = /^[1-9]\d{6,14}$/.test(phone);
  const canWhatsApp = /^[1-9]\d{6,14}$/.test(whatsapp);
  const email = contact?.email?.trim() || "";
  const canEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  async function move() {
    if (movePending.current) return;
    movePending.current = true;
    setMoving(true); setError("");
    try {
      const response = await fetch(`/api/data/${encodeURIComponent(record.id)}/to-lead`, { method: "POST", signal: AbortSignal.timeout(120_000) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to move to Leads.");
      onChanged(); router.push("/leads");
    } catch (error) {
      setError(error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
        ? "The move response took too long. Check Leads or refresh this campaign before trying again."
        : error instanceof Error ? error.message : "Unable to move to Leads.");
    }
    finally { movePending.current = false; setMoving(false); }
  }
  return <>
        <div className="space-y-2">
        <div className="grid grid-cols-3 gap-1.5 whitespace-nowrap [&>a]:justify-center">
          <DataRecordCall id={record.id} phone={phone} name={contact?.name || record.company.name} disabled={!canCall || !record.canManage}
            onSaved={onChanged} />
          <a href={canWhatsApp ? `https://wa.me/${whatsapp}` : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!canWhatsApp}
            aria-label={`WhatsApp ${contact?.name || record.company.name}`}
            title={canWhatsApp ? `WhatsApp +${whatsapp}` : "No valid WhatsApp or contact number saved"}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-1.5 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
            <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
          </a>
          <a href={canEmail ? `mailto:${encodeURIComponent(email)}` : undefined} aria-disabled={!canEmail}
            aria-label={`Email ${contact?.name || record.company.name}`}
            title={canEmail ? `Email ${email}` : "No valid email address saved"}
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-1.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
            <Mail className="h-3.5 w-3.5" /> Email
          </a>
        </div>
        {record.payload.lastCall && <p className="whitespace-normal text-[11px] text-slate-600">
          <span className="font-semibold text-sky-700">Last called: </span>
          {new Date(record.payload.lastCall.occurredAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST
          <span className="block">{record.payload.lastCall.contactName} · +{record.payload.lastCall.phone} · {record.payload.lastCall.staffName}</span>
          <span className="block text-slate-400">Dialer requested · Call result pending</span>
        </p>}
        <div className={`grid items-center gap-1.5 whitespace-nowrap [&>a]:justify-center [&>button]:justify-center [&>button]:min-h-8 grid-cols-2`}>
        {onMoveToCampaign ? record.canManage && <button type="button" onClick={onMoveToCampaign} className="inline-flex h-8 items-center justify-center rounded-lg bg-indigo-600 px-1.5 text-xs font-semibold text-white">Move to campaign</button> : record.lead ? <Link className="inline-flex h-8 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 px-1.5 text-xs font-semibold text-indigo-600" href="/leads">View Lead →</Link> : record.leadId ? <span className="text-center text-xs text-slate-500">Moved to Leads</span> : record.canManage && <button type="button" disabled={moving} onClick={() => void move()} className="inline-flex h-8 items-center justify-center rounded-lg bg-indigo-600 px-1.5 text-xs font-semibold text-white disabled:opacity-50">{moving ? "Moving…" : "Go to Lead →"}</button>}
          {(!record.leadId || record.lead) && <WorkflowActions campaignId={campaignId} step={record.lead ? "LEADS" : "DATA"} recordId={record.lead?.id || record.id} />}
        </div>
        {record.canManage && <div className="grid grid-cols-2 gap-1.5 [&>button]:justify-center [&>p]:col-span-2"><DataRecordActions record={record} onChanged={onChanged} /></div>}
        <DataShareToChat id={record.id} name={record.company.name} />
        </div>
        {!canCall && !canWhatsApp && <p className="mt-2 text-xs text-slate-400">No contact number saved.</p>}
    {error && <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p>}
  </>;
}
