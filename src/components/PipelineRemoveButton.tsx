"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "react-toastify";
import { useAuth } from "@/components/AppShell";
import { canRemovePipelineRecord, hasUserPermission } from "@/lib/rbac";

export function PipelineRemoveButton({ resource, id, name, onRemoved }: {
  resource: "leads" | "enquiries";
  id: string;
  name: string;
  onRemoved: () => void;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!user || !canRemovePipelineRecord(user) || !hasUserPermission(user, `${resource}:delete`)) return null;

  const lead = resource === "leads";
  const label = `Delete ${lead ? "lead" : "enquiry"} ${name}`;
  async function remove() {
    const linked = lead ? "activities" : "activities and quotations";
    if (busy || !window.confirm(`${label}? This permanently deletes the record and its linked ${linked}.`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/${resource}/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || "Unable to remove record.");
      }
      onRemoved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to remove record.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button type="button" aria-label={label} disabled={busy} onClick={remove}
      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50">
      <Trash2 size={14} /> {busy ? "Deleting…" : "Delete"}
    </button>
  );
}
