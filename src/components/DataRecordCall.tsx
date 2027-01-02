"use client";

import { useRef, useState } from "react";
import { Phone } from "lucide-react";

export type DataLastCall = {
  activityId: string; occurredAt: string; phone: string; contactName: string;
  staffId: string; staffName: string;
};

export function DataRecordCall({ id, phone, name, disabled, compact = false, onSaved }: {
  id: string; phone: string; name: string; disabled: boolean; compact?: boolean;
  onSaved: (lastCall: DataLastCall) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  async function call() {
    if (disabled || lock.current) return;
    lock.current = true; setSaving(true); setError("");
    try {
      const response = await fetch(`/api/data/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "LOG_CALL", phone }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to save call time. Try again.");
      onSaved(json.record.payload.lastCall);
      window.location.assign(`tel:+${phone}`);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to save call time. Try again.");
    } finally { lock.current = false; setSaving(false); }
  }
  return <div className="min-w-0">
    <button type="button" aria-label={`Call ${name}`} disabled={disabled || saving} onClick={() => void call()}
      title={disabled ? "No valid number or permission to record this call" : `Call +${phone}`}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-2 text-xs font-semibold text-sky-700 transition-colors hover:bg-sky-100 disabled:opacity-50 ${compact ? "h-7" : "h-10 w-full"}`}>
      <Phone className="h-3.5 w-3.5 shrink-0" />{saving ? "Saving…" : "Call"}
    </button>
    {error && <p role="alert" className="mt-1 whitespace-normal text-xs text-rose-600">{error}</p>}
  </div>;
}
