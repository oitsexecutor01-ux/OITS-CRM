"use client";

import { useState } from "react";
import { Phone, MessageSquare, Mail, Bot, Send, CheckCircle2 } from "lucide-react";
import { Modal } from "@/components/Modal";

interface ContactShortcutsProps {
  name: string;
  phone?: string | null;
  whatsappNumber?: string | null;
  email?: string | null;
  companyId?: string;
  contactId?: string;
  enquiryId?: string;
  onActionComplete?: () => void;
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
}: ContactShortcutsProps) {
  const [modalMode, setModalMode] = useState<"CALL" | "WHATSAPP" | "EMAIL" | null>(null);
  const [waTemplate, setWaTemplate] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [outcome, setOutcome] = useState("");
  const [useAiCall, setUseAiCall] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const targetPhone = whatsappNumber || phone || "";

  const openModal = (mode: "CALL" | "WHATSAPP" | "EMAIL") => {
    setModalMode(mode);
    setWaTemplate("");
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
        const res = await fetch("/api/integrations/whatsapp/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            toPhone: targetPhone,
            templateName: waTemplate.trim() || null,
            body: messageBody.trim(),
            companyId: companyId || null,
            contactId: contactId || null,
            enquiryId: enquiryId || null,
          }),
        });
        const json = await res.json();
        if (!res.ok) {
          setFeedback(json.error || "Failed to send WhatsApp message.");
          return;
        }
        setModalMode(null);
        onActionComplete?.();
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
          <button
            type="button"
            onClick={() => openModal("CALL")}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2 py-1 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 transition"
            title="Call or AI Call & Log Outcome"
          >
            <Phone className="h-3 w-3" />
            Call
          </button>
        )}
        {targetPhone && (
          <button
            type="button"
            onClick={() => openModal("WHATSAPP")}
            className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 transition"
            title="Send WhatsApp & Log"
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
          {modalMode === "CALL" && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-xs">
              <a
                href={`tel:${phone || targetPhone}`}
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
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Approved Template Name (optional, required outside 24h window)
              </label>
              <input
                type="text"
                value={waTemplate}
                onChange={(e) => setWaTemplate(e.target.value)}
                placeholder="e.g. oits_followup_intro"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {modalMode === "WHATSAPP"
                ? "Message Body *"
                : useAiCall
                ? "AI Call Objective *"
                : "Interaction Summary *"}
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
              required
            />
          </div>

          {!useAiCall && modalMode !== "WHATSAPP" && (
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
                ? "Send WhatsApp"
                : useAiCall
                ? "Start AI Call"
                : "Log Outcome"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
