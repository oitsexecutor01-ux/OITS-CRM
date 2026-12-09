"use client";

import { useRef, useState } from "react";

export function DataRecordRemark({ id, companyName, value, canManage, onSaved }: {
  id: string;
  companyName: string;
  value: string;
  canManage: boolean;
  onSaved: (remark: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const savingRef = useRef(false);
  const changed = text.trim() !== value;

  async function save() {
    if (!canManage || savingRef.current || !changed) return;
    savingRef.current = true; setSaving(true); setError(""); setSaved(false);
    try {
      const response = await fetch(`/api/data/${id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ remark: text }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Unable to save remark.");
      setDraft(null);
      setSaved(true);
      onSaved(json.record.payload.remark);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to save remark.");
    } finally { savingRef.current = false; setSaving(false); }
  }

  if (!canManage) return <p className="min-w-52 max-w-72 whitespace-pre-wrap break-words text-xs text-slate-600">{value || "—"}</p>;

  return <div className="w-60 space-y-1.5">
    <textarea aria-label={`Remark for ${companyName}`} rows={3} maxLength={4000} value={text} disabled={saving}
      placeholder="Call / WhatsApp response…"
      onChange={event => { setDraft(event.target.value); setSaved(false); }}
      className="w-full resize-y rounded-lg border border-slate-200 bg-white px-2 py-2 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none disabled:opacity-60" />
    <div className="flex items-center justify-between gap-2">
      <span className="text-[11px] text-slate-400">{text.length}/4000</span>
      <button type="button" disabled={saving || !changed} onClick={() => void save()}
        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{saving ? "Saving…" : "Save"}</button>
    </div>
    {saved && <p role="status" className="text-xs text-emerald-600">Saved</p>}
    {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
  </div>;
}
