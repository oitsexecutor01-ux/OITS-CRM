"use client";

import { useState } from "react";
import { Phone, MessageSquare, Mail, Bot, Send, CheckCircle2 } from "lucide-react";
import { Modal } from "@/components/Modal";
import { normalizePhone } from "@/lib/validators";

interface ContactShortcutsProps {
  name: string;
  phone?: string | null;
  whatsappNumber?: string | null;
  email?: string | null;
  companyId?: string;
  contactId?: string;
  enquiryId?: string;
  onActionComplete?: () => void;
  trackCallClick?: boolean;
  currentUserId?: string;
  callReadOnly?: boolean;
  lastCall?: { id: string; occurredAt: string; outcome: string | null; summary: string; staff: { id: string; name: string } } | null;
}

export function ContactShortcuts({
  name,
  phone,
  whatsappNumber,
  email,
  companyId,
  contactId,
  enquiryId,
  onActionComplete,
  trackCallClick = false,
  currentUserId,
  callReadOnly = false,
  lastCall,
}: ContactShortcutsProps) {
  const [modalMode, setModalMode] = useState<"CALL" | "WHATSAPP" | "EMAIL" | null>(null);
  const [messageBody, setMessageBody] = useState("");
  const [outcome, setOutcome] = useState("");
  const [useAiCall, setUseAiCall] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [recordingCall, setRecordingCall] = useState(false);
  const [callActivityId, setCallActivityId] = useState<string | null>(null);
  const [callResult, setCallResult] = useState("");
  const [sheetNotice, setSheetNotice] = useState<{ status: string; message: string } | null>(null);
  const [callError, setCallError] = useState<string | null>(null);

  const startTrackedCall = async () => {
    if (recordingCall || !contactId) return;
    setRecordingCall(true);
    setCallError(null);
    setSheetNotice(null);
    try {
      const res = await fetch(`/api/contacts/${contactId}/call`, { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Could not save call.");
      setCallActivityId(json.activity.id);
      setCallResult("");
      openModal("CALL");
      setSheetNotice(json.sheet);
      onActionComplete?.();
    } catch (error) {
      setCallError(error instanceof Error ? error.message : "Could not save call. Try again.");
    } finally { setRecordingCall(false); }
  };

  const retrySheet = async () => {
    setRecordingCall(true);
    try {
      const res = await fetch(`/api/contacts/${contactId}/call`, { method: "PUT" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Sheet retry failed.");
      setSheetNotice(json.sheet);
    } catch { setSheetNotice({ status: "FAILED", message: "Sheet retry failed. Try again shortly." }); }
    finally { setRecordingCall(false); }
  };

  const targetPhone = whatsappNumber || phone || "";
  const dialPhone = normalizePhone(phone || targetPhone);

  const openModal = (mode: "CALL" | "WHATSAPP" | "EMAIL") => {
    setModalMode(mode);
    setMessageBody("");
    setOutcome("");
    setUseAiCall(false);
    setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      if (modalMode === "WHATSAPP") {
        const recipient = normalizePhone(targetPhone);
        if (!/^[1-9]\d{6,14}$/.test(recipient)) {
          setFeedback("Enter a valid WhatsApp number with its country code in the contact details.");
          return;
        }
        // Open during the submit gesture so mobile browsers can hand off to WhatsApp.
        // Opening a draft does not confirm that the staff member sent the message.
        window.location.assign(`https://wa.me/${recipient}?text=${encodeURIComponent(messageBody.trim())}`);
        setModalMode(null);
        return;
      }

      if (modalMode === "CALL" && useAiCall) {
        const res = await fetch("/api/integrations/ai-call/trigger", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone: phone || targetPhone,
            objective: messageBody.trim() || `Follow-up call with ${name}`,
            companyId: companyId || null,
            contactId: contactId || null,
            enquiryId: enquiryId || null,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setFeedback(json.error || "Failed to trigger AI call.");
          return;
        }
        setModalMode(null);
        onActionComplete?.();
        return;
      }

      if (modalMode === "CALL" && trackCallClick && callActivityId) {
        const res = await fetch(`/api/contacts/${contactId}/call`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ activityId: callActivityId, outcome: callResult, remark: messageBody }),
        });
        const json = await res.json();
        if (!res.ok) { setFeedback(json.error || "Could not save call result."); return; }
        setSheetNotice(json.sheet);
        setModalMode(null);
        onActionComplete?.();
        return;
      }

      // Log Call or Email interaction outcome
      const res = await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: modalMode === "EMAIL" ? "EMAIL" : "CALL",
          summary: messageBody.trim() || `${modalMode} interaction with ${name}`,
          outcome: outcome.trim() || null,
          companyId: companyId || null,
          contactId: contactId || null,
          enquiryId: enquiryId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback(json.error || "Failed to log interaction.");
        return;
      }
      setModalMode(null);
      onActionComplete?.();
    } catch {
      setFeedback("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="inline-flex flex-wrap items-center gap-1.5">
        {(phone || whatsappNumber) && (
          <a
            href={dialPhone ? `tel:+${dialPhone}` : undefined}
            aria-disabled={recordingCall || callReadOnly || !dialPhone}
            onClick={(event) => {
              if (recordingCall || callReadOnly || !dialPhone) {
                event.preventDefault();
                return;
              }
              if (trackCallClick && contactId) void startTrackedCall();
              else openModal("CALL");
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition aria-disabled:opacity-50 ${lastCall ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100"}`}
            title="Open phone dialer and log call result"
          >
            <Phone className="h-3 w-3" />
            {recordingCall ? "Saving…" : lastCall ? "Call again" : "Call"}
          </a>
        )}
        {targetPhone && (
          <button
            type="button"
            onClick={() => openModal("WHATSAPP")}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition"
            title="Open WhatsApp on your device"
          >
            <MessageSquare className="h-3 w-3" />
            WhatsApp
          </button>
        )}
        {email && (
          <button
            type="button"
            onClick={() => openModal("EMAIL")}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 transition"
            title="Email & Log Outcome"
          >
            <Mail className="h-3 w-3" />
            Email
          </button>
        )}
      </div>

      {lastCall && <div className="mt-2 space-y-0.5 text-[11px] text-slate-600">
        <p className="font-semibold text-emerald-700">Last call: {new Date(lastCall.occurredAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })} IST</p>
        <p>{lastCall.outcome?.replaceAll("_", " ") || "Result pending"} · {lastCall.staff.name}</p>
        <p className="max-w-sm whitespace-pre-wrap break-words">{lastCall.summary}</p>
        {trackCallClick && !callReadOnly && <div className="flex flex-wrap gap-3">
          {lastCall.staff.id === currentUserId && <button type="button" disabled={recordingCall} className="font-semibold text-indigo-700 underline" onClick={() => {
            openModal("CALL"); setCallActivityId(lastCall.id); setCallResult(lastCall.outcome || "");
            setMessageBody(lastCall.outcome ? lastCall.summary : "");
          }}>Update last result</button>}
          <button type="button" disabled={recordingCall} className="font-semibold text-indigo-700 underline" onClick={() => void retrySheet()}>Sync latest call to Sheet</button>
        </div>}
      </div>}
      {callError && <p role="alert" className="mt-1 text-xs text-rose-600">{callError}</p>}
      {sheetNotice && <div role="status" className={`mt-1 text-[11px] ${sheetNotice.status === "FAILED" ? "text-amber-700" : "text-slate-500"}`}>
        {sheetNotice.message}
        {sheetNotice.status === "FAILED" && <button type="button" disabled={recordingCall} onClick={() => void retrySheet()} className="ml-2 font-semibold underline disabled:opacity-50">Retry Sheet update</button>}
      </div>}
      <Modal
        open={Boolean(modalMode)}
        onClose={() => setModalMode(null)}
        title={
          modalMode === "WHATSAPP"
            ? `WhatsApp: ${name}`
            : modalMode === "CALL"
            ? `Call: ${name}`
            : `Email: ${name}`
        }
        subtitle={
          modalMode === "EMAIL"
            ? email || ""
            : targetPhone
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {modalMode === "CALL" && trackCallClick && <>
            {sheetNotice && <p className="text-xs text-amber-700">{sheetNotice.message}</p>}
            <p className="text-xs text-slate-500">Call attempt saved. Complete the call in your phone dialer, then return here to save the result and remark.</p>
            {!useAiCall && <label className="block text-xs font-semibold text-slate-700">Call result *
              <select required value={callResult} onChange={e => setCallResult(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm">
                <option value="">Select result after calling</option>
                <option value="CONNECTED">Connected</option>
                <option value="REJECTED">Rejected</option>
                <option value="NOT_CONNECTED">Not Connected</option>
              </select>
            </label>}
          </>}
          {modalMode === "CALL" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-xs">
              <a
                href={dialPhone ? `tel:+${dialPhone}` : undefined}
                className="font-semibold text-sky-700 hover:underline"
              >
                Dial {phone || targetPhone} in device phone →
              </a>
              <label className="inline-flex items-center gap-1.5 font-semibold text-indigo-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useAiCall}
                  onChange={(e) => setUseAiCall(e.target.checked)}
                />
                <Bot className="h-3.5 w-3.5" />
                Trigger AI Call
              </label>
            </div>
          )}

          {modalMode === "EMAIL" && email && (
            <div className="rounded-xl bg-slate-50 p-3 text-xs">
              <a
                href={`mailto:${email}`}
                className="font-semibold text-indigo-700 hover:underline"
              >
                Open {email} in mail client →
              </a>
            </div>
          )}

          {modalMode === "WHATSAPP" && (
            <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">
              Continue to WhatsApp, then press Send there. The message will use the
              WhatsApp account active on your device, so check that your staff number
              is selected. Replies will appear in that WhatsApp account.
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {modalMode === "WHATSAPP"
                ? "Message (optional)"
                : useAiCall
                ? "AI Call Objective *"
                : modalMode === "CALL" && trackCallClick ? "Call remark" : "Interaction Summary *"}
            </label>
            <textarea
              rows={3}
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              placeholder={
                modalMode === "WHATSAPP"
                  ? "Enter WhatsApp message..."
                  : "Summarize what was discussed..."
              }
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              required={modalMode !== "WHATSAPP" && !(modalMode === "CALL" && trackCallClick && !useAiCall)}
            />
          </div>

          {!useAiCall && modalMode !== "WHATSAPP" && !(modalMode === "CALL" && trackCallClick) && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Outcome / Next Step
              </label>
              <input
                type="text"
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                placeholder="e.g. Requested proposal by Friday"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
          )}

          {feedback && <p className="text-xs font-medium text-rose-600">{feedback}</p>}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalMode(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {modalMode === "WHATSAPP" || useAiCall ? (
                <Send className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              {submitting
                ? "Processing..."
                : modalMode === "WHATSAPP"
                ? "Continue to WhatsApp"
                : useAiCall
                ? "Start AI Call"
                : modalMode === "CALL" && trackCallClick ? "Save Call Result" : "Log Outcome"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
