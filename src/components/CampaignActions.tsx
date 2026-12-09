"use client";

import { useRef, useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { useAuth } from "./AppShell";
import { hasUserPermission } from "@/lib/rbac";
import { CampaignForm, type EditableCampaign } from "./CampaignForm";

export function CampaignActions({ campaign, onSaved, onDeleted }: { campaign: EditableCampaign; onSaved: () => void; onDeleted: () => void }) {
  const { user } = useAuth();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deleting = useRef(false);
  if (!user || !hasUserPermission(user, "leads:write")) return null;
  async function remove() {
    if (deleting.current || !window.confirm(`Delete campaign "${campaign.name}"?\n\nThe campaign and its saved selection will be removed. Original Data records will be kept. This cannot be undone.`)) return;
    deleting.current = true; setBusy(true); setError("");
    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campaign.id)}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to delete campaign.");
      onDeleted();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to delete campaign."); }
    finally { deleting.current = false; setBusy(false); }
  }
  return <div className="space-y-2">
    {editing && <CampaignForm campaign={campaign} onClose={() => setEditing(false)} onSaved={onSaved} />}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy || editing} onClick={() => { setError(""); setEditing(true); }} aria-label={`Edit campaign ${campaign.name}`} className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 disabled:opacity-50"><Pencil className="h-3.5 w-3.5" />Edit</button>
      <button type="button" disabled={busy || editing} onClick={() => void remove()} aria-label={`Delete campaign ${campaign.name}`} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" />{busy ? "Deleting…" : "Delete"}</button>
    </div>
    {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
  </div>;
}
