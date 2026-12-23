"use client";
import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { useLiveRefresh } from "./RealtimeProvider";
type Workspace = { id: string; name: string; phone: string; address: string; logo: string; subscriptionPlan?: string; storage: { usedBytes: number; limitBytes: number; percent: number; warning: string | null } };

const PLAN_LABELS: Record<string, { label: string; className: string }> = {
  starter: { label: "Starter", className: "bg-slate-700/80 text-slate-200 border-slate-600/60" },
  plus: { label: "Plus", className: "bg-indigo-500/20 text-indigo-300 border-indigo-400/30" },
  team: { label: "Team", className: "bg-emerald-500/20 text-emerald-300 border-emerald-400/30" },
};
export function CompanyWorkspace({ compact = false }: { compact?: boolean }) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null); const [canManage, setCanManage] = useState(false);
  const [form, setForm] = useState({ name: "", phone: "", address: "", logo: "" });
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(async (resetForm = true) => {
    const r = await fetch(compact ? "/api/workspace?compact=1" : "/api/workspace", { cache: "no-store" }); const d = await r.json(); if (!r.ok) throw new Error(d.error);
    setWorkspace(d.workspace); setCanManage(d.canManage); if (resetForm && !compact) setForm({ name: d.workspace.name, phone: d.workspace.phone, address: d.workspace.address, logo: d.workspace.logo });
  }, [compact]);
  useLiveRefresh(["team"], () => load(false).catch(() => {}), true, false);
  useEffect(() => {
    void Promise.resolve().then(() => load()).catch(e => setError(e.message));
    const onUpdate = () => { if (!document.hidden) void load(false).catch(() => {}); };
    window.addEventListener("oits:workspace-updated", onUpdate);
    document.addEventListener("visibilitychange", onUpdate);
    return () => { window.removeEventListener("oits:workspace-updated", onUpdate); document.removeEventListener("visibilitychange", onUpdate); };
  }, [load]);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { const r = await fetch("/api/workspace", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) }); const d = await r.json(); if (!r.ok) throw new Error(d.error); await load(); setNotice("Company details saved."); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to save company."); } finally { setBusy(false); }
  }
  if (compact) {
    if (!workspace) return null;
    const plan = PLAN_LABELS[workspace.subscriptionPlan ?? "starter"] ?? PLAN_LABELS.starter;
    return (
      <div className="px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          <p className="truncate font-semibold">{workspace.name}</p>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-none ${plan.className}`}>
            {plan.label}
          </span>
        </div>
        {workspace.storage.warning && <p className="mt-1 text-amber-500">Storage {workspace.storage.percent.toFixed(0)}% used. Open Settings to manage storage.</p>}
      </div>
    );
  }
  const field = "rounded-lg border border-border bg-background px-3 py-2 text-sm";
  return <section className="space-y-4 rounded-3xl border border-border bg-card p-5 sm:p-8"><h2 className="text-lg font-semibold">Company & Storage</h2>{error && <p role="alert" className="text-sm text-red-600">{error}</p>}{notice && <p role="status" className="text-sm text-green-600">{notice}</p>}{workspace && <><div className="flex justify-between text-sm"><span>{workspace.name}</span><span>{(workspace.storage.usedBytes / 1000000).toFixed(2)} MB / {(workspace.storage.limitBytes / 1000000).toFixed(0)} MB</span></div><progress className="h-3 w-full accent-amber-500" aria-label="Company storage used" max={100} value={workspace.storage.percent} /><p className="text-xs text-muted-foreground">Shared by all staff in your company. Includes CRM records, chat, sheet snapshots and stored company logo. Import source files are processed without being stored.</p>{workspace.storage.warning && <p role="status" className="text-sm text-amber-600">{workspace.storage.warning === "FULL" ? "Storage is full. Delete records to free space." : "Storage is running low. Delete unused records to free space."}</p>}{canManage && <form onSubmit={save} className="grid gap-4"><label className="grid gap-1 text-sm">Company name<input required maxLength={160} className={field} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label><label className="grid gap-1 text-sm">Phone<input maxLength={40} className={field} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></label><label className="grid gap-1 text-sm">Address<textarea maxLength={1000} className={field} value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></label><label className="grid gap-1 text-sm">Company logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => { const file = e.target.files?.[0]; if (!file) return; if (file.size > 140000) { setError("Choose a logo smaller than 140 KB."); return; } const reader = new FileReader(); reader.onload = () => setForm(current => ({ ...current, logo: String(reader.result) })); reader.readAsDataURL(file); }} /></label>{form.logo && <div className="flex items-center gap-3"><Image unoptimized width={64} height={64} src={form.logo} alt="Company logo" className="h-16 w-16 object-contain" /><button type="button" className="text-sm underline" onClick={() => setForm({ ...form, logo: "" })}>Remove logo</button></div>}<button disabled={busy} className="w-fit rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50">{busy ? "Saving…" : "Save company details"}</button></form>}</>}</section>;
}
