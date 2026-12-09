"use client";

import { useState } from "react";
import { useAuth } from "./AppShell";
import { LocationFields, LocationMap, emptyLocation, locationDraft } from "./ClientLocation";
import { Modal } from "./Modal";
import { locationSchema, type LocationCompany } from "@/lib/location";
import { canEditWork } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";

export function CompanyLocationCard({ company, onSaved }: {
  company: LocationCompany & { id: string; name: string; assignedStaff?: { id: string } | null };
  onSaved: () => Promise<void>;
}) {
  const { user } = useAuth();
  const canEdit = !!user && hasUserPermission(user, "companies:write") && canEditWork(user, company.assignedStaff?.id);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ ...emptyLocation });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = locationSchema.safeParse({ ...draft, latitude: draft.latitude === "" ? undefined : Number(draft.latitude), longitude: draft.longitude === "" ? undefined : Number(draft.longitude) });
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setSaving(true); setError("");
    try {
      const response = await fetch(`/api/companies/${company.id}/location`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save location.");
      setOpen(false); await onSaved();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save location."); }
    finally { setSaving(false); }
  };
  return <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
    <div className="flex items-center justify-between gap-3"><h2 className="text-base font-semibold">Company Location</h2>{canEdit && <button type="button" onClick={() => { setDraft(locationDraft(company)); setError(""); setOpen(true); }} className="text-xs font-semibold text-indigo-600">Add / Edit location</button>}</div>
    <LocationMap company={company} name={company.name} />
    <Modal open={open} onClose={() => { if (!saving) setOpen(false); }} title="Company Location"><form onSubmit={save} className="space-y-4"><LocationFields value={draft} onChange={setDraft} />{error && <p role="alert" className="text-sm text-rose-600">{error}</p>}<button disabled={saving} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save Location"}</button></form></Modal>
  </div>;
}
