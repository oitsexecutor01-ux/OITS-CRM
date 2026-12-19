"use client";

import { useState } from "react";
import { Check, Pencil, Save, SlidersHorizontal } from "lucide-react";
import {
  ADDITIONAL_FEATURES,
  BASIC_FEATURE_LABELS,
  type AdditionalFeatureId,
  displayBusinessCategory,
  getBusinessCategoryPreset,
  getEnabledWorkspaceFeatures,
} from "@/lib/business-categories";
import type { AuthUser } from "@/components/AppShell";

export function WorkspaceFeaturesEditor({
  organization,
  refreshUser,
}: {
  organization: NonNullable<AuthUser["organization"]>;
  refreshUser: () => Promise<void>;
}) {
  const enabled = getEnabledWorkspaceFeatures(organization);
  const recommended = getBusinessCategoryPreset(organization.businessCategory)?.recommendedFeatures ?? [];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AdditionalFeatureId[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dirty = draft.length !== enabled.length || draft.some(id => !enabled.includes(id));

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !dirty) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/onboarding/features", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabledFeatures: draft }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to update workspace features.");
      await refreshUser();
      setEditing(false);
      setNotice("Workspace features updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update workspace features.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-foreground">
            <SlidersHorizontal className="h-4 w-4 text-primary" /> Choose Features
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage optional modules for {organization.name}. Basic CRM features are always included.
          </p>
        </div>
        {!editing && (
          <button type="button" onClick={() => { setDraft(enabled); setError(""); setNotice(""); setEditing(true); }}
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold text-foreground hover:bg-accent">
            <Pencil className="h-4 w-4" /> Edit Features
          </button>
        )}
      </div>
      {notice && <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-foreground">{notice}</p>}
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-foreground">{error}</p>}
      {!editing ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">{enabled.length} of {ADDITIONAL_FEATURES.length} optional features enabled</p>
          <div className="flex flex-wrap gap-1.5">
            {ADDITIONAL_FEATURES.filter(feature => enabled.includes(feature.id)).map(feature => (
              <span key={feature.id} className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium text-foreground">
                <Check className="h-3 w-3 text-emerald-600" /> {feature.label}
              </span>
            ))}
            {!enabled.length && <p className="text-sm text-muted-foreground">Basic features only.</p>}
          </div>
        </div>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="font-medium text-foreground">{draft.length} of {ADDITIONAL_FEATURES.length} selected</p>
            <p className="text-xs text-muted-foreground">{displayBusinessCategory(organization.businessCategory, organization.customBusinessCategory)}</p>
          </div>
          <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
            <legend className="sr-only">Additional Features</legend>
            {ADDITIONAL_FEATURES.map(feature => {
              const checked = draft.includes(feature.id);
              return (
                <label key={feature.id} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${checked ? "border-primary/60 bg-primary/5 ring-1 ring-primary/20" : "border-border bg-background hover:border-primary/30"}`}>
                  <input type="checkbox" checked={checked} onChange={() => setDraft(previous => previous.includes(feature.id) ? previous.filter(id => id !== feature.id) : [...previous, feature.id])}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded accent-primary" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-foreground">{feature.label}</span>
                      {recommended.includes(feature.id) && <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">Recommended</span>}
                    </div>
                    <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{feature.description}</p>
                  </div>
                </label>
              );
            })}
          </fieldset>
          <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
            <p className="text-xs font-semibold text-muted-foreground">Basic Features (Always Included)</p>
            <div className="flex flex-wrap gap-1.5">
              {BASIC_FEATURE_LABELS.map(label => <span key={label} className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs"><Check className="h-3 w-3 text-emerald-600" /> {label}</span>)}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Turning off a module hides it from your workspace menu. Existing records, services and staff permissions are not changed.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" disabled={saving} onClick={() => { setEditing(false); setError(""); }} className="rounded-lg border border-border bg-background px-4 py-2.5 text-sm font-semibold hover:bg-accent disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={saving || !dirty} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50">
              <Save className="h-4 w-4" /> {saving ? "Saving…" : "Save Features"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
