"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Users, HardDrive, ShieldCheck, LogOut, RefreshCw, Search, X } from "lucide-react";

type Company = {
  id: string; name: string; phone: string; address: string; createdAt: string; isSuspended: boolean;
  workers: number; activeWorkers: number; storageUsedBytes: string; storageLimitBytes: string;
  owners: { name: string; email: string }[];
};
type Overview = {
  companies: Company[]; total: number; page: number; pageSize: number;
  summary: { companies: number; suspended: number; workers: number; owners: number; activeWorkers: number; storageUsedBytes: string; storageLimitBytes: string };
};
type Staff = { id: string; name: string; email: string; roleTitle: string | null; role: string; departmentName: string | null; department: string | null; isOwner: boolean; isActive: boolean };
type Detail = { company: Pick<Company, "id" | "name" | "phone" | "address" | "createdAt" | "isSuspended">; members: Staff[]; total: number; page: number; pageSize: number };
const date = (value: string) => new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
const bytes = (value: string) => `${(Number(value) / 1_000_000).toLocaleString("en-IN", { maximumFractionDigits: 2 })} MB`;
const button = "inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-50";
const field = "rounded-xl border border-border bg-card px-3 py-2 text-sm";

export function PlatformAdminPanel({ email }: { email: string }) {
  const router = useRouter();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Company | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [staffSearch, setStaffSearch] = useState("");
  const [staffQuery, setStaffQuery] = useState("");
  const [staffPage, setStaffPage] = useState(1);
  const [staffLoading, setStaffLoading] = useState(false);
  const [confirmation, setConfirmation] = useState<Company | null>(null);
  const [saving, setSaving] = useState(false);
  const api = useCallback(async (url: string, init?: RequestInit) => {
    const response = await fetch(url, { ...init, cache: "no-store" });
    if (response.status === 401) { router.replace("/platform-admin/login"); throw new Error("Your admin session has expired. Sign in again."); }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Unable to load platform data.");
    return data;
  }, [router]);
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    const timer = setTimeout(() => { setStaffQuery(staffSearch); setStaffPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [staffSearch]);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      setLoading(true); setError("");
      try { const data = await api(`/api/platform-admin/companies?${new URLSearchParams({ search: query, status, page: String(page) })}`, { signal: controller.signal }); if (!controller.signal.aborted) setOverview(data); }
      catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load companies."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [api, query, status, page, revision]);
  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    void (async () => {
      setStaffLoading(true);
      try { const data = await api(`/api/platform-admin/companies/${encodeURIComponent(selected.id)}?${new URLSearchParams({ search: staffQuery, page: String(staffPage) })}`, { signal: controller.signal }); if (!controller.signal.aborted) setDetail(data); }
      catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Unable to load staff."); }
      finally { if (!controller.signal.aborted) setStaffLoading(false); }
    })();
    return () => controller.abort();
  }, [api, selected, staffQuery, staffPage]);
  useEffect(() => {
    if (!selected && !confirmation) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape" && !saving) { setSelected(null); setConfirmation(null); } };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [selected, confirmation, saving]);
  async function changeStatus() {
    if (!confirmation) return;
    setSaving(true); setError("");
    try {
      await api(`/api/platform-admin/companies/${encodeURIComponent(confirmation.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isSuspended: !confirmation.isSuspended }) });
      setConfirmation(null); setRevision(value => value + 1);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to update company."); }
    finally { setSaving(false); }
  }
  async function logout() {
    try { await api("/api/platform-admin/logout", { method: "POST" }); router.replace("/platform-admin/login"); router.refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : "Unable to sign out."); }
  }
  const summary = overview?.summary;
  const cards = [
    { label: "Companies", value: summary?.companies, sub: `${(summary?.companies || 0) - (summary?.suspended || 0)} active`, icon: Building2 },
    { label: "Workers", value: summary?.workers, sub: `${summary?.owners || 0} owners counted separately`, icon: Users },
    { label: "Active worker accounts", value: summary?.activeWorkers, sub: "Enabled accounts; company access follows status", icon: ShieldCheck },
    { label: "Suspended companies", value: summary?.suspended, sub: "Company access paused", icon: Building2 },
    { label: "Storage used", value: summary ? bytes(summary.storageUsedBytes) : undefined, sub: summary ? `of ${bytes(summary.storageLimitBytes)} allocated` : "Company storage", icon: HardDrive },
  ];
  return <main className="mx-auto min-h-screen max-w-screen-2xl space-y-6 p-4 md:p-8">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex items-center gap-3"><div className="rounded-2xl bg-primary/10 p-3 text-primary"><ShieldCheck size={28} /></div><div><p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">OITS CRM</p><h1 className="text-2xl font-bold">Platform Admin</h1><p className="mt-1 break-all text-xs text-muted-foreground">{email}</p></div></div>
      <div className="flex gap-2"><button className={button} disabled={loading} onClick={() => setRevision(v => v + 1)}><RefreshCw size={16} />Refresh</button><button className={button} onClick={() => void logout()}><LogOut size={16} />Sign out</button></div>
    </header>
    {error && <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600">{error}</p>}
    <section aria-label="Platform overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{cards.map(card => <div key={card.label} className="rounded-2xl border border-border bg-card p-5"><card.icon className="mb-4 text-primary" size={22} /><p className="text-xs text-muted-foreground">{card.label}</p><p className="mt-1 text-2xl font-bold">{card.value ?? "—"}</p><p className="mt-2 text-xs text-muted-foreground">{card.sub}</p></div>)}</section>
    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border p-5"><div><h2 className="text-lg font-semibold">Registered companies</h2><p className="mt-1 text-xs text-muted-foreground">Owners and workers are separate. Archived staff are excluded.</p></div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto"><div className="relative min-w-0 flex-1"><Search size={15} className="absolute left-3 top-3 text-muted-foreground" /><input aria-label="Search companies" placeholder="Company name, phone or ID" className={`${field} w-full pl-9 sm:w-64`} value={search} onChange={e => setSearch(e.target.value)} /></div><select aria-label="Company status" className={field} value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="all">All companies</option><option value="active">Active</option><option value="suspended">Suspended</option></select></div>
      </div>
      <div className="overflow-x-auto" aria-busy={loading}><table className="w-full min-w-[950px] text-left text-sm"><thead className="bg-secondary/40 text-xs text-muted-foreground"><tr>{["Company", "Owner", "Workers", "Storage", "Joined", "Status", "Actions"].map(label => <th key={label} className="px-5 py-3 font-medium">{label}</th>)}</tr></thead><tbody>
        {!overview && loading && <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">Loading companies…</td></tr>}
        {overview?.companies.map(company => <tr key={company.id} className="border-t border-border align-top"><td className="px-5 py-4"><p className="font-semibold">{company.name}</p><p className="mt-1 text-xs text-muted-foreground">{company.phone || "No phone added"}</p></td><td className="px-5 py-4">{company.owners.length ? company.owners.map(owner => <div key={owner.email} className="mb-1"><p>{owner.name}</p><p className="text-xs text-muted-foreground">{owner.email}</p></div>) : <span className="text-muted-foreground">No owner marked</span>}</td><td className="px-5 py-4"><p className="font-semibold">{company.workers}</p><p className="mt-1 text-xs text-muted-foreground">{company.activeWorkers} enabled</p></td><td className="px-5 py-4"><p className="whitespace-nowrap text-xs">{bytes(company.storageUsedBytes)} / {bytes(company.storageLimitBytes)}</p><progress className="mt-2 h-1.5 w-full accent-current text-primary" aria-label={`${company.name} storage usage`} max={Number(company.storageLimitBytes) || 1} value={Number(company.storageUsedBytes)} /></td><td className="whitespace-nowrap px-5 py-4 text-xs">{date(company.createdAt)}</td><td className="px-5 py-4"><span className={`rounded-full px-2.5 py-1 text-xs ${company.isSuspended ? "bg-red-500/10 text-red-600" : "bg-emerald-500/10 text-emerald-600"}`}>{company.isSuspended ? "Suspended" : "Active"}</span></td><td className="px-5 py-4"><div className="flex gap-2"><button className={button} onClick={() => { setSelected(company); setDetail(null); setStaffSearch(""); setStaffQuery(""); setStaffPage(1); }}>View team</button><button className={`${button} ${company.isSuspended ? "text-emerald-600" : "text-red-600"}`} onClick={() => { setError(""); setConfirmation(company); }}>{company.isSuspended ? "Reactivate" : "Suspend"}</button></div></td></tr>)}
        {overview && !overview.companies.length && <tr><td colSpan={7} className="p-10 text-center text-muted-foreground">No companies match your filters.</td></tr>}
      </tbody></table></div>
      {overview && <Pager page={overview.page} total={overview.total} size={overview.pageSize} busy={loading} onPage={setPage} />}
    </section>
    {selected && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><section role="dialog" aria-modal="true" aria-labelledby="company-team-title" className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-border bg-card shadow-xl"><header className="flex items-start justify-between gap-4 border-b border-border p-5"><div><h2 id="company-team-title" className="text-lg font-bold">{selected.name} · Team</h2><p className="mt-1 text-xs text-muted-foreground">{selected.phone || "No phone"} · Joined {date(selected.createdAt)}</p>{selected.address && <p className="mt-1 text-xs text-muted-foreground">{selected.address}</p>}</div><button autoFocus aria-label="Close team" className={button} onClick={() => setSelected(null)}><X size={18} /></button></header><div className="overflow-y-auto p-5"><input className={`${field} mb-4 w-full`} aria-label="Search company staff" placeholder="Search name, email or role" value={staffSearch} onChange={e => setStaffSearch(e.target.value)} />
        {staffLoading ? <p className="p-8 text-center text-muted-foreground">Loading team…</p> : detail && detail.company.id === selected.id ? <><div className="overflow-x-auto"><table className="w-full min-w-[550px] text-left text-sm"><thead><tr>{["Member", "Role", "Department", "Account status"].map(label => <th className="pb-3 text-xs text-muted-foreground" key={label}>{label}</th>)}</tr></thead><tbody>{detail.members.map(member => <tr key={member.id} className="border-t border-border"><td className="py-3 pr-3"><p className="font-medium">{member.name}{member.isOwner && <span className="ml-2 rounded bg-primary/10 px-2 py-0.5 text-xs text-primary">Owner</span>}</p><p className="mt-1 text-xs text-muted-foreground">{member.email}</p></td><td className="py-3 pr-3">{member.roleTitle || member.role.replaceAll("_", " ")}</td><td className="py-3 pr-3">{member.departmentName || member.department || "—"}</td><td className="py-3">{detail.company.isSuspended ? "Company suspended" : member.isActive ? "Active" : "Inactive / invited"}</td></tr>)}</tbody></table>{!detail.members.length && <p className="py-8 text-center text-muted-foreground">No staff match your search.</p>}</div><Pager page={detail.page} total={detail.total} size={detail.pageSize} busy={staffLoading} onPage={setStaffPage} /></> : <p className="p-6 text-muted-foreground">Team details unavailable.</p>}
      </div></section></div>}
    {confirmation && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"><section role="dialog" aria-modal="true" aria-labelledby="status-title" className="w-full max-w-md space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xl"><h2 id="status-title" className="text-lg font-bold">{confirmation.isSuspended ? "Reactivate" : "Suspend"} {confirmation.name}?</h2><p className="text-sm text-muted-foreground">{confirmation.isSuspended ? "Company access will resume. Individually inactive staff accounts will stay inactive." : "The owner and all staff will lose company access. Saved data will remain available when you reactivate the company."}</p>{error && <p role="alert" className="text-sm text-red-600">{error}</p>}<div className="flex justify-end gap-2"><button autoFocus className={button} disabled={saving} onClick={() => setConfirmation(null)}>Cancel</button><button className={`${button} ${confirmation.isSuspended ? "text-emerald-600" : "text-red-600"}`} disabled={saving} onClick={() => void changeStatus()}>{saving ? "Saving…" : confirmation.isSuspended ? "Reactivate company" : "Suspend company"}</button></div></section></div>}
  </main>;
}
function Pager({ page, total, size, busy, onPage }: { page: number; total: number; size: number; busy: boolean; onPage: (page: number) => void }) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4 text-xs text-muted-foreground"><span>{total ? `${(page - 1) * size + 1}–${Math.min(page * size, total)} of ${total}` : "0 results"} · Page {page} of {Math.max(1, Math.ceil(total / size))}</span><div className="flex gap-2"><button className={button} disabled={busy || page <= 1} onClick={() => onPage(page - 1)}>Previous</button><button className={button} disabled={busy || page * size >= total} onClick={() => onPage(page + 1)}>Next</button></div></div>;
}
