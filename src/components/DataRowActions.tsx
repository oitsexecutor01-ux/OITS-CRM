"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, MessageSquare, Mail, Megaphone, ArrowRight } from "lucide-react";
import { toast } from "react-toastify";
import { useAuth } from "./AppShell";
import { hasUserPermission } from "@/lib/rbac";
import { DataRecordCall, type DataLastCall } from "./DataRecordCall";
import { DataRecordActions } from "./DataRecordActions";
import { DataShareToChat } from "./DataShareToChat";
import { WorkflowActions } from "./WorkflowActions";
import { normalizePhone } from "@/lib/validators";
import type { ExportDataRow } from "@/lib/data-export";
import type { ProfileContact } from "@/lib/profile-contact";

export type ActionDataRecord = ExportDataRow & {
  company: ExportDataRow["company"] & { industry: string | null; city: string | null; client360Visible?: boolean };
  canManage: boolean; leadId: string | null; lead: { id: string } | null;
  payload: ExportDataRow["payload"] & { lastCall?: DataLastCall };
};

export function DataRowActions({ record, contact, onChanged, onMoveToCampaign, onClient360Saved, campaignId }: {
  record: ActionDataRecord; contact: ProfileContact | null; onChanged: () => void;
  onMoveToCampaign?: () => void; onClient360Saved?: () => void; campaignId?: string;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const [savingToClient360, setSavingToClient360] = useState(false);
  const canSaveToClient360 = onClient360Saved && record.canManage && user
    && hasUserPermission(user, "companies:read") && hasUserPermission(user, "companies:write");
  const movePending = useRef(false);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState("");
  const phone = normalizePhone(contact?.phone || contact?.whatsappNumber);
  const whatsapp = normalizePhone(contact?.whatsappNumber || contact?.phone);
  const canCall = /^[1-9]\d{6,14}$/.test(phone);
  const canWhatsApp = /^[1-9]\d{6,14}$/.test(whatsapp);
  const email = contact?.email?.trim() || "";
  const canEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  async function saveToClient360() {
    if (!canSaveToClient360 || savingToClient360 || record.company.client360Visible) return;
    setSavingToClient360(true);
    try {
      const response = await fetch(`/api/data/${encodeURIComponent(record.id)}/save-to-client-360`, { method: "POST" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to save to Client 360.");
      onClient360Saved?.();
      toast.success("Saved to Client 360.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to save to Client 360.");
    } finally {
      setSavingToClient360(false);
    }
  }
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
    <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] [&>:is(button,a)]:flex [&>:is(button,a)]:h-10 [&>:is(button,a)]:w-full [&>:is(button,a)]:min-w-0 [&>:is(button,a)]:items-center [&>:is(button,a)]:justify-center [&>:is(button,a)]:gap-1.5 [&>:is(button,a)]:px-2 [&>:is(button,a)]:text-center [&>:is(button,a)]:text-xs [&>:is(button,a)]:leading-tight [&>:is(button,a)]:transition-colors [&>:is(button,a)>svg]:shrink-0 [&>p]:col-span-full">
      <DataRecordCall id={record.id} phone={phone} name={contact?.name || record.company.name} disabled={!canCall || !record.canManage}
        onSaved={onChanged} />
      <a href={canWhatsApp ? `https://wa.me/${whatsapp}` : undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!canWhatsApp}
        aria-label={`WhatsApp ${contact?.name || record.company.name}`}
        title={canWhatsApp ? `WhatsApp +${whatsapp}` : "No valid WhatsApp or contact number saved"}
        className="rounded-lg border border-emerald-200 bg-emerald-50 font-semibold text-emerald-700 hover:bg-emerald-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
        <MessageSquare className="h-3.5 w-3.5" /> WhatsApp
      </a>
      <a href={canEmail ? `mailto:${encodeURIComponent(email)}` : undefined} aria-disabled={!canEmail}
        aria-label={`Email ${contact?.name || record.company.name}`}
        title={canEmail ? `Email ${email}` : "No valid email address saved"}
        className="rounded-lg border border-slate-200 bg-white font-semibold text-slate-700 hover:bg-slate-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50">
        <Mail className="h-3.5 w-3.5" /> Email
      </a>
      {onMoveToCampaign ? record.canManage && (
        <button type="button" onClick={onMoveToCampaign} className="rounded-lg bg-indigo-600 font-semibold text-white hover:bg-indigo-700">
          <Megaphone className="h-3.5 w-3.5" /> Move to campaign
        </button>
      ) : record.lead ? (
        <Link className="rounded-lg border border-indigo-200 bg-indigo-50 font-semibold text-indigo-600 hover:bg-indigo-100" href="/leads">View Lead <ArrowRight className="h-3.5 w-3.5" /></Link>
      ) : record.leadId ? (
        <span className="flex h-10 items-center justify-center text-center text-xs text-slate-500">Moved to Leads</span>
      ) : record.canManage && (
        <button type="button" disabled={moving} onClick={() => void move()} className="rounded-lg bg-indigo-600 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
          {moving ? "Moving…" : "Go to Lead"} <ArrowRight className="h-3.5 w-3.5" />
        </button>
      )}
      {(!record.leadId || record.lead) && <WorkflowActions campaignId={campaignId} step={record.lead ? "LEADS" : "DATA"} recordId={record.lead?.id || record.id} />}
      {canSaveToClient360 && (
        <button type="button" disabled={savingToClient360 || record.company.client360Visible}
          onClick={() => void saveToClient360()}
          className="rounded-lg border border-indigo-200 bg-indigo-50 font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-70">
          <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
          {record.company.client360Visible ? "Saved to Client 360" : savingToClient360 ? "Saving…" : "Save to Client 360"}
        </button>
      )}
      <DataShareToChat id={record.id} name={record.company.name} />
      {record.canManage && <DataRecordActions record={record} onChanged={onChanged} />}
    </div>
    {record.payload.lastCall && <p className="mt-2 whitespace-normal text-[11px] text-slate-600">
      <span className="font-semibold text-sky-700">Last called: </span>
      {new Date(record.payload.lastCall.occurredAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST
      <span className="block">{record.payload.lastCall.contactName} · +{record.payload.lastCall.phone} · {record.payload.lastCall.staffName}</span>
      <span className="block text-slate-400">Dialer requested · Call result pending</span>
    </p>}
    {!canCall && !canWhatsApp && <p className="mt-2 text-xs text-slate-400">No contact number saved.</p>}
    {error && <p role="alert" className="mt-2 text-xs text-rose-700">{error}</p>}
  </>;
}
