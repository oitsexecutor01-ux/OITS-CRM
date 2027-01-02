"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { RecordDataStatus } from "@/components/RecordDataStatus";
import { PageHelp } from "@/components/PageHelp";
import type { EnquiryStage } from "@prisma/client";
import { FormScanner } from "@/components/FormScanner";
import { savedSalesProfile } from "@/lib/sales-flow-client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  BriefcaseBusiness,
  Calendar,
  User,
  CheckCircle2,
  Save,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { ActivityTimeline, type ActivityItem } from "@/components/ActivityTimeline";
import { ContactShortcuts } from "@/components/ContactShortcuts";
import { useAuth } from "@/components/AppShell";
import { canEditWork } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";
import { celebrate } from "@/lib/celebrate";
import { ENQUIRY_STAGES, formatCurrency, formatDate } from "@/lib/utils";

interface EnquiryDetail {
  id: string;
  title: string;
  service: string;
  requirement: string;
  quotedAmount?: string | number | null;
  currency: string;
  stage: EnquiryStage;
  profile?: unknown;
  expectedDecisionDate?: string | null;
  notes?: string | null;
  lostReason?: string | null;
  companyId: string;
  company: {
    id: string;
    name: string;
    city?: string | null;
    contacts: { id: string; name: string; phone?: string | null; email?: string | null }[];
    client?: { id: string; clientCode: string; status: string } | null;
  };
  contact?: { id: string; name: string } | null;
  owner?: { id: string; name: string } | null;
  client?: { id: string; clientCode: string; convertedAt: string } | null;
  activities: ActivityItem[];
}

export default function EnquiryDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const canConvertClient = user ? hasUserPermission(user, "enquiries:convert_client") : false;
  const canAssign = user ? hasUserPermission(user, "assignments:manage") : false;

  const [enquiry, setEnquiry] = useState<EnquiryDetail | null>(null);
  const canWrite = !!user && hasUserPermission(user, "enquiries:write") && canEditWork(user, enquiry?.owner?.id);
  const canWriteActivity = !!user && hasUserPermission(user, "activities:write") && canEditWork(user, enquiry?.owner?.id);
  const [staff, setStaff] = useState<{ id: string; name: string; role?: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Editable fields
  const [stage, setStage] = useState<EnquiryDetail["stage"]>("NEW");
  const [quotedAmount, setQuotedAmount] = useState("");
  const [expectedDecisionDate, setExpectedDecisionDate] = useState("");
  const [notes, setNotes] = useState("");
  const [lostReason, setLostReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);

  // Convert to Client modal
  const [convertOpen, setConvertOpen] = useState(false);
  const [convertMode, setConvertMode] = useState<"NEW_OR_PROMOTE" | "EXISTING_CLIENT">(
    "NEW_OR_PROMOTE"
  );
  const [existingClients, setExistingClients] = useState<
    { id: string; clientCode: string; company: { name: string } }[]
  >([]);
  const [existingClientId, setExistingClientId] = useState("");
  const [additionalNotes, setAdditionalNotes] = useState("");
  const [agreedScope, setAgreedScope] = useState("");
  const [acceptedQuoteRef, setAcceptedQuoteRef] = useState("");
  const [deliveryOwnerId, setDeliveryOwnerId] = useState("");
  const [kickoffDate, setKickoffDate] = useState("");
  const [targetDeliveryDate, setTargetDeliveryDate] = useState("");
  const conversionPending = useRef(false);
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);

  const loadSequence = useRef(0);
  const loadEnquiry = useCallback(async (background = false, signal?: AbortSignal) => {
    const sequence = ++loadSequence.current;
    try {
      const res = await fetch(`/api/enquiries/${params.id}`, { signal, cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (signal?.aborted || sequence !== loadSequence.current) return;
      if (!res.ok) throw new Error(json.error || "Enquiry not found.");
      if (!background) setError(null);
      const e: EnquiryDetail = json.enquiry;
      setEnquiry(current => background && JSON.stringify(current) === JSON.stringify(e) ? current : e);
      if (!background) {
        setStage(e.stage);
        setQuotedAmount(e.quotedAmount !== null && e.quotedAmount !== undefined ? String(e.quotedAmount) : "");
        setExpectedDecisionDate(
          e.expectedDecisionDate ? e.expectedDecisionDate.slice(0, 10) : ""
        );
        setNotes(e.notes || "");
        setLostReason(e.lostReason || "");
      }
    } catch (err) {
      if (background || signal?.aborted || sequence !== loadSequence.current) return;
      setError(err instanceof Error ? err.message : "Failed to load enquiry.");
    } finally {
      if (!signal?.aborted && sequence === loadSequence.current) setLoading(false);
    }
  }, [params.id]);
  useLiveRefresh(["enquiries", "quotations", "activities", "follow-ups", "team"], signal => loadEnquiry(true, signal), !loading && !saving && !convertOpen && !converting);


  useEffect(() => {
    const controller = new AbortController();
    const sequence = loadSequence;
    void Promise.resolve().then(() => { if (!controller.signal.aborted) return loadEnquiry(false, controller.signal); });
    fetch("/api/users")
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((d) => setStaff(d.users || []))
      .catch(() => {});
    return () => { controller.abort(); sequence.current++; };
  }, [loadEnquiry]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enquiry) return;
    setSaving(true);
    setSaveMessage(null);
    setSaveError(null);
    try {
      const res = await fetch(`/api/enquiries/${enquiry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          stage,
          quotedAmount: quotedAmount ? Number(quotedAmount) : null,
          expectedDecisionDate: expectedDecisionDate || null,
          notes: notes || null,
          lostReason: stage === "LOST" ? lostReason || null : null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save enquiry.");
      if (stage === "WON" && enquiry.stage !== "WON") celebrate("won", { title: "Deal Won! 🏆", text: enquiry.company.name });
      setSaveMessage(stage === "REPEAT" ? "Repeat sent to Leads. Changes saved." : "Changes saved.");
      await loadEnquiry();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Unable to save enquiry.");
    } finally {
      setSaving(false);
    }
  };

  const openConvertModal = async () => {
    setConvertError(null);
    setConvertMode("NEW_OR_PROMOTE");
    setAdditionalNotes("");
    const profile = savedSalesProfile(enquiry?.profile);
    setAgreedScope(enquiry?.requirement || profile?.agreedScope || "");
    setAcceptedQuoteRef(profile?.acceptedQuoteRef || "");
    const firstDelivery = staff.find((s) => s.role === "DELIVERY_STAFF");
    setDeliveryOwnerId(firstDelivery?.id || "");
    setKickoffDate(profile?.kickoffDate || "");
    setTargetDeliveryDate(profile?.targetDeliveryDate || "");
    try {
      const res = await fetch("/api/clients", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json().catch(() => ({}));
        setExistingClients(json.clients || []);
        if (json.clients?.length > 0) {
          setExistingClientId(json.clients[0].id);
        }
      }
    } catch {
      // Allow modal to open with NEW_OR_PROMOTE even if existing clients fail to load.
    }
    setConvertOpen(true);
  };

  const handleConvertClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enquiry || conversionPending.current) return;
    conversionPending.current = true;
    setConverting(true);
    setConvertError(null);
    try {
      const res = await fetch(`/api/enquiries/${enquiry.id}/convert-client`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: convertMode,
          existingClientId: convertMode === "EXISTING_CLIENT" ? existingClientId : null,
          additionalNotes: additionalNotes || null,
          agreedScope: agreedScope || null,
          acceptedQuoteRef: acceptedQuoteRef || null,
          deliveryOwnerId: deliveryOwnerId || null,
          kickoffDate: kickoffDate || null,
          targetDeliveryDate: targetDeliveryDate || null,
          handoffNotes: additionalNotes || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setConvertError(json.error || "Conversion failed.");
        return;
      }
      if (convertMode === "NEW_OR_PROMOTE" && !enquiry.company.client) celebrate("new-client");
      setConvertOpen(false);
      router.push(`/clients/${json.client.id}`);
    } catch {
      setConvertError("Network error.");
    } finally {
      conversionPending.current = false;
      setConverting(false);
    }
  };

  if (loading) {
    return <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" />;
  }

  if (error || !enquiry) {
    return (
      <div className="space-y-4">
        <Link
          href="/enquiries"
          className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Pipeline
        </Link>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error || "Enquiry not found."}
        </div>
      </div>
    );
  }

  const stageMeta = ENQUIRY_STAGES.find((s) => s.key === enquiry.stage);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/enquiries"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Enquiry Pipeline
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">{enquiry.title}<PageHelp page="enquiry-detail" /></h1>
            <RecordDataStatus step="ENQUIRY" recordId={enquiry.id} />
            <span
              className={`rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                stageMeta?.color || ""
              }`}
            >
              {stageMeta?.label || enquiry.stage}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <Link
              href={`/companies/${enquiry.company.id}`}
              className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
            >
              <Building2 className="h-3.5 w-3.5" />
              {enquiry.company.name}
            </Link>
            <span className="inline-flex items-center gap-1">
              <User className="h-3.5 w-3.5" />
              Owner:{" "}
              {canAssign ? (
                <select
                  value={enquiry.owner?.id || ""}
                  onChange={async (e) => {
                    if (!e.target.value) return;
                    setAssignError(null);
                    try {
                      const res = await fetch("/api/assignments", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          targetType: "ENQUIRY",
                          targetId: enquiry.id,
                          assignedToId: e.target.value,
                        }),
                      });
                      const json = await res.json().catch(() => ({}));
                      if (!res.ok) throw new Error(json.error || "Failed to update owner.");
                      void loadEnquiry();
                    } catch (err) {
                      setAssignError(err instanceof Error ? err.message : "Failed to update owner.");
                    }
                  }}
                  className="ml-1 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700"
                >
                  <option value="">Unassigned</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              ) : (
                enquiry.owner?.name || "Unassigned"
              )}
            </span>
            {enquiry.expectedDecisionDate && (
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                Decision: {formatDate(enquiry.expectedDecisionDate)}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {enquiry.client ? (
            <Link
              href={`/clients/${enquiry.client.id}`}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2 text-sm font-semibold text-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              Converted ({enquiry.client.clientCode})
            </Link>
          ) : (
            enquiry.stage === "WON" &&
            canConvertClient && (
              <button
                type="button"
                onClick={openConvertModal}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 shadow-sm transition"
              >
                <BriefcaseBusiness className="h-4 w-4" />
                Go to Client
              </button>
            )
          )}
        </div>
      </div>

      {assignError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {assignError}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Left: Quotation & Stage Form */}
        <div className="space-y-6 lg:col-span-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Requirement & Quotation</h2>
            <div className="rounded-xl bg-slate-50 p-3.5 text-sm">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Service: {enquiry.service}
              </div>
              <p className="mt-1.5 text-slate-700 whitespace-pre-wrap">{enquiry.requirement}</p>
              <div className="mt-3 text-base font-bold text-slate-900">
                Quoted: {formatCurrency(enquiry.quotedAmount, enquiry.currency)}
              </div>
              {enquiry.company.contacts[0] && (
                <div className="mt-3 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-600">
                    Contact: {enquiry.company.contacts[0].name}
                  </span>
                  <ContactShortcuts
                    name={enquiry.company.contacts[0].name}
                    phone={enquiry.company.contacts[0].phone}
                    email={enquiry.company.contacts[0].email}
                    companyId={enquiry.companyId}
                    contactId={enquiry.company.contacts[0].id}
                    enquiryId={enquiry.id}
                    onActionComplete={() => loadEnquiry(true)}
                  />
                </div>
              )}
            </div>

            <form onSubmit={handleSave} className="space-y-3.5">
              {canWrite && <FormScanner fields={["quotedAmount", "expectedDecisionDate"]} values={{ quotedAmount, expectedDecisionDate }} onApply={scan => {
                if (scan.quotedAmount) setQuotedAmount(scan.quotedAmount);
                if (scan.expectedDecisionDate) setExpectedDecisionDate(scan.expectedDecisionDate);
              }} />}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Stage</label>
                <select
                  value={stage}
                  disabled={!canWrite}
                  onChange={(e) => setStage(e.target.value as EnquiryDetail["stage"])}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                >
                  {stage === "LOST" && <option value="LOST">Lost (History)</option>}
                  {ENQUIRY_STAGES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Quoted Amount ({enquiry.currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    disabled={!canWrite}
                    value={quotedAmount}
                    onChange={(e) => setQuotedAmount(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Expected Decision Date
                  </label>
                  <input
                    type="date"
                    disabled={!canWrite}
                    value={expectedDecisionDate}
                    onChange={(e) => setExpectedDecisionDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                  />
                </div>
              </div>

              {stage === "LOST" && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Lost Reason
                  </label>
                  <input
                    type="text"
                    disabled={!canWrite}
                    value={lostReason}
                    onChange={(e) => setLostReason(e.target.value)}
                    placeholder="Budget, timeline, competitor..."
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
                <textarea
                  rows={3}
                  disabled={!canWrite}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                />
              </div>

              {saveError && (
                <p role="alert" className="text-xs font-semibold text-rose-600">{saveError}</p>
              )}
              {saveMessage && (
                <p className="text-xs font-semibold text-emerald-600">{saveMessage}</p>
              )}

              {canWrite && (
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  {saving ? "Saving..." : "Update Enquiry"}
                </button>
              )}
            </form>
          </div>
        </div>

        {/* Right: Activity Timeline */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-3">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Activity Timeline</h2>
          <ActivityTimeline
            activities={enquiry.activities}
            companyId={enquiry.companyId}
            enquiryId={enquiry.id}
            contacts={enquiry.company.contacts}
            onActivityAdded={() => loadEnquiry(true)}
            canWrite={canWriteActivity}
          />
        </div>
      </div>

      {/* Convert to Client Modal */}
      <Modal
        open={convertOpen}
        onClose={() => { if (!converting) setConvertOpen(false); }}
        title="Convert Won Enquiry to Client"
        subtitle="Preserves original notes, quotation details, and full activity history without duplicating companies."
      >
        <form onSubmit={handleConvertClient} className="space-y-4">
          <FormScanner fields={["requirement", "acceptedQuoteRef", "kickoffDate", "targetDeliveryDate"]} values={{ requirement: agreedScope, acceptedQuoteRef, kickoffDate, targetDeliveryDate }} onApply={scan => {
            if (scan.requirement) setAgreedScope(scan.requirement);
            if (scan.acceptedQuoteRef) setAcceptedQuoteRef(scan.acceptedQuoteRef);
            if (scan.kickoffDate) setKickoffDate(scan.kickoffDate);
            if (scan.targetDeliveryDate) setTargetDeliveryDate(scan.targetDeliveryDate);
          }} />
          <div className="space-y-2">
            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
              <input
                type="radio"
                name="convertMode"
                checked={convertMode === "NEW_OR_PROMOTE"}
                onChange={() => setConvertMode("NEW_OR_PROMOTE")}
                className="mt-1"
              />
              <div>
                <div className="text-sm font-semibold text-slate-900">
                  {enquiry.company.client
                    ? `Link to ${enquiry.company.name} (${enquiry.company.client.clientCode})`
                    : `Promote "${enquiry.company.name}" to New Client`}
                </div>
                <div className="text-xs text-slate-500">
                  Reuses the existing company record to prevent duplicates.
                </div>
              </div>
            </label>

            {existingClients.length > 0 && (
              <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 cursor-pointer hover:bg-slate-50">
                <input
                  type="radio"
                  name="convertMode"
                  checked={convertMode === "EXISTING_CLIENT"}
                  onChange={() => setConvertMode("EXISTING_CLIENT")}
                  className="mt-1"
                />
                <div className="flex-1">
                  <div className="text-sm font-semibold text-slate-900">
                    Attach to an Existing Client
                  </div>
                  {convertMode === "EXISTING_CLIENT" && (
                    <select
                      value={existingClientId}
                      onChange={(e) => setExistingClientId(e.target.value)}
                      className="mt-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    >
                      {existingClients.map((cl) => (
                        <option key={cl.id} value={cl.id}>
                          {cl.clientCode} — {cl.company.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </label>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Delivery Owner
              </label>
              <select
                value={deliveryOwnerId}
                onChange={(e) => setDeliveryOwnerId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Accepted Quote Ref
              </label>
              <input
                type="text"
                value={acceptedQuoteRef}
                onChange={(e) => setAcceptedQuoteRef(e.target.value)}
                placeholder="Auto-filled if accepted quote exists"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Kickoff Date
              </label>
              <input
                type="date"
                value={kickoffDate}
                onChange={(e) => setKickoffDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Target Delivery Date
              </label>
              <input
                type="date"
                value={targetDeliveryDate}
                onChange={(e) => setTargetDeliveryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Agreed Scope
            </label>
            <textarea
              rows={2}
              value={agreedScope}
              onChange={(e) => setAgreedScope(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Handoff Notes (optional)
            </label>
            <textarea
              rows={3}
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              placeholder="Kickoff expectations, billing contact, or delivery notes..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {convertError && <p className="text-xs font-medium text-rose-600">{convertError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConvertOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={converting}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {converting ? "Converting..." : "Confirm Conversion"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
