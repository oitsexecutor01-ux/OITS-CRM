"use client";

import { useState } from "react";
import { Modal } from "@/components/Modal";
import {
  formatAccessExpiry,
  isGrantActive,
  type AccessDuration,
  type AdminPageAccessMap,
} from "@/lib/admin-page-access";

const DURATION_OPTIONS: { value: AccessDuration; label: string }[] = [
  { value: "1d", label: "1 Day" },
  { value: "2d", label: "2 Days" },
  { value: "3d", label: "3 Days" },
  { value: "custom", label: "Custom" },
  { value: "permanent", label: "Permanent" },
];

export function TeamPageAccessModal({
  member,
  grants,
  onClose,
  onSaved,
}: {
  member: { id: string; name: string; email: string };
  grants: AdminPageAccessMap;
  onClose: () => void;
  onSaved: (next: AdminPageAccessMap) => void;
}) {
  const [page, setPage] = useState<"all" | "office-log" | "staff-profile" | "billing">("all");
  const [duration, setDuration] = useState<AccessDuration>("1d");
  const [customDays, setCustomDays] = useState("7");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const entry = grants[member.id];
  const officeGrant = entry?.officeLog ?? null;
  const staffGrant = entry?.staffProfile ?? null;
  const billingGrant = entry?.billing ?? null;
  const officeActive = isGrantActive(officeGrant);
  const staffActive = isGrantActive(staffGrant);
  const billingActive = isGrantActive(billingGrant);

  async function submit(action: "grant" | "revoke", targetPage: "all" | "both" | "office-log" | "staff-profile" | "billing") {
    setError("");
    const parsedDays = Number(customDays);
    if (action === "grant" && duration === "custom") {
      if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365) {
        setError("Enter custom days between 1 and 365.");
        return;
      }
    }
    setBusy(true);
    try {
      const res = await fetch("/api/admin-page-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: member.id,
          page: targetPage,
          action,
          ...(action === "grant" ? { duration } : {}),
          ...(action === "grant" && duration === "custom" ? { customDays: parsedDays } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to update access.");
      onSaved(data.grants ?? {});
      window.dispatchEvent(new Event("oits:admin-page-access-updated"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to update access.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title={`Page Access · ${member.name}`}>
      <div className="space-y-4">
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Office Log</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${officeActive ? "bg-emerald-500/15 text-emerald-700" : "bg-muted text-muted-foreground"}`}>
                {formatAccessExpiry(officeGrant)}
              </span>
            </div>
            {officeActive && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit("revoke", "office-log")}
                className="mt-2 text-xs font-medium text-red-600 underline disabled:opacity-50"
              >
                Revoke Office Log
              </button>
            )}
          </div>
          <div className="rounded-xl border border-border bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Staff Profile</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${staffActive ? "bg-emerald-500/15 text-emerald-700" : "bg-muted text-muted-foreground"}`}>
                {formatAccessExpiry(staffGrant)}
              </span>
            </div>
            {staffActive && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit("revoke", "staff-profile")}
                className="mt-2 text-xs font-medium text-red-600 underline disabled:opacity-50"
              >
                Revoke Staff Profile
              </button>
            )}
          </div>
          <div className="rounded-xl border border-border bg-muted/20 p-3 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold">Billing</span>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${billingActive ? "bg-emerald-500/15 text-emerald-700" : "bg-muted text-muted-foreground"}`}>
                {formatAccessExpiry(billingGrant)}
              </span>
            </div>
            {billingActive && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit("revoke", "billing")}
                className="mt-2 text-xs font-medium text-red-600 underline disabled:opacity-50"
              >
                Revoke Billing
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Grant access to</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {([["all", "All Pages"], ["office-log", "Office Log"], ["staff-profile", "Staff Profile"], ["billing", "Billing"]] as const).map(([value, lbl]) => (
              <button
                key={value}
                type="button"
                onClick={() => setPage(value)}
                className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${
                  page === value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background hover:bg-muted/40"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Duration</div>
          <div className="flex flex-wrap gap-2">
            {DURATION_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setDuration(opt.value)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  duration === opt.value
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background hover:bg-muted/40"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {duration === "custom" && (
            <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              <span>Number of days</span>
              <input
                type="number"
                min={1}
                max={365}
                value={customDays}
                onChange={(e) => setCustomDays(e.target.value)}
                className="w-24 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-foreground"
              />
            </label>
          )}
        </div>

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {(officeActive || staffActive || billingActive) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void submit("revoke", "all")}
              className="rounded-lg border border-red-300 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
            >
              Revoke All
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit("grant", page)}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy ? "Saving…" : "Grant Access"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
