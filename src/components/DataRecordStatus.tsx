"use client";

import { useRecordDataStatus } from "./RecordDataStatus";
import { announceDataStatus } from "@/lib/record-data-status";
import { useState } from "react";

export type DataStatus = "HOT" | "WARM" | "COLD" | null;

export function DataRecordStatus({ id, companyName, value, canManage, onSaved }: {
  id: string;
  companyName: string;
  value: DataStatus;
  canManage: boolean;
  onSaved: (status: DataStatus) => void;
}) {
  const { recordStatus } = useRecordDataStatus("DATA", id);
  const currentValue = recordStatus ? recordStatus.status : value;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const color = currentValue === "HOT" ? "border-rose-200 bg-rose-50 text-rose-700"
    : currentValue === "WARM" ? "border-amber-200 bg-amber-50 text-amber-700"
    : currentValue === "COLD" ? "border-sky-200 bg-sky-50 text-sky-700"
    : "border-slate-200 bg-white text-slate-600";

  async function save(status: DataStatus) {
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/data/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to save status.");
      onSaved(json.record.payload.status);
      announceDataStatus(id, json.record.payload.status);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to save status.");
    } finally { setSaving(false); }
  }

  return <div className="min-w-28 space-y-1">
    <select aria-label={`Status for ${companyName}`} aria-busy={saving} value={currentValue ?? ""}
      disabled={!canManage || saving} onChange={event => void save((event.target.value || null) as DataStatus)}
      className={`w-full rounded-lg border px-2 py-2 text-xs font-semibold disabled:opacity-60 ${color}`}>
      <option value="">—</option>
      <option value="HOT">Hot</option>
      <option value="WARM">Warm</option>
      <option value="COLD">Cold</option>
    </select>
    {saving && <p role="status" className="text-xs text-slate-500">Saving…</p>}
    {error && <p role="alert" className="max-w-44 text-xs text-rose-600">{error}</p>}
  </div>;
}
