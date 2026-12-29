"use client";

import Link from "next/link";
import { PasswordInput } from "@/components/PasswordInput";
import { useCallback, useEffect, useState } from "react";
import type { Department, OrgRole, UserRole } from "@prisma/client";
import { useAuth } from "@/components/AppShell";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import { TeamOrganizationChart } from "@/components/TeamOrganizationChart";
import { Modal } from "@/components/Modal";
import { TeamAttendanceLocationModal } from "./TeamAttendanceLocationModal";
import { TeamPageAccessModal } from "./TeamPageAccessModal";
import type { AdminPageAccessMap } from "@/lib/admin-page-access";
import { ModulePermissions } from "@/components/ModulePermissions";
import { ORG_LABELS, DEPARTMENT_LABELS, isLeadership, creatableRoles, reportingBranchIds } from "@/lib/organization";
import type { AttendanceSchedule } from "@/lib/attendance-shift";
import { resolveUserGeofence, type OfficeGeofence } from "@/lib/attendance";
import { assignableStaffPermissions, hasUserPermission, permissionsForRole, ROLE_LABELS } from "@/lib/rbac";
import { planLimits } from "@/lib/subscription-limits";
import { SIDEBAR_VISIBILITY_FEATURES } from "@/lib/sidebar-features";
import { SearchBox } from "@/components/SearchBox";
import { Check, Copy, Link2, Loader2, MapPin, Pencil, ShieldCheck, Trash2 } from "lucide-react";
import { matchesSearch } from "@/lib/search";

const RADIUS_PRESETS = [50, 100, 200, 500] as const;
type AttendanceMode = "none" | "restricted" | "field";

type Member = { id: string; shiftStart?: string | null; shiftEnd?: string | null; name: string; email: string; role: UserRole; orgRole: OrgRole | null; department: Department | null; division: string | null; reportsToId: string | null; reportsTo: { name: string } | null; isActive: boolean; roleTitle?: string | null; departmentName?: string | null; isOwner?: boolean; manageTeam?: boolean; permissions?: string[]; hiddenSidebarItems?: string[] };
const label = (m: Member) => m.roleTitle || (m.orgRole ? ORG_LABELS[m.orgRole] : ROLE_LABELS[m.role]);
const department = (m: Member) => m.departmentName || (m.department ? DEPARTMENT_LABELS[m.department] : "");
const field = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";
const button = "rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50";
const actionBtn = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-medium transition";
const empty = { scheduleType: "FULL_TIME" as AttendanceSchedule["type"], shiftStart: "", shiftEnd: "", name: "", email: "", password: "", roleTitle: "", departmentName: "", reportsToId: "", manageTeam: false, permissions: [] as string[], hiddenSidebarItems: [] as string[], invite: true };
export default function TeamPage() {
  const { user } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [search, setSearch] = useState(""); const [tree, setTree] = useState(false);
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<Member | null>(null);
  const [form, setForm] = useState(empty); const [error, setError] = useState(""); const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false); const [inviteUrl, setInviteUrl] = useState("");
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteTitle, setInviteTitle] = useState("Invitation link");
  const [inviteMemberName, setInviteMemberName] = useState("");
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState<Member | null>(null);
  const [geofence, setGeofence] = useState<OfficeGeofence | null>(null);
  const [manageableIds, setManageableIds] = useState<string[] | null>([]);
  const [canEditGeofence, setCanEditGeofence] = useState(false);
  const [locationTarget, setLocationTarget] = useState<Member | null>(null);
  const [pageAccessGrants, setPageAccessGrants] = useState<AdminPageAccessMap>({});
  const [pageAccessTarget, setPageAccessTarget] = useState<Member | null>(null);
  const [attMode, setAttMode] = useState<AttendanceMode>("none");
  const [attLat, setAttLat] = useState("");
  const [attLng, setAttLng] = useState("");
  const [attRadiusMode, setAttRadiusMode] = useState("50");
  const [attCustomRadius, setAttCustomRadius] = useState("50");
  const [attLocating, setAttLocating] = useState(false);
  const load = useCallback(async () => { const r = await fetch("/api/users", { cache: "no-store" }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "Unable to load team members."); setMembers(d.users); setError(""); }, []);
  useEffect(() => { void Promise.resolve().then(() => load()).catch(e => setError(e instanceof Error ? e.message : "Unable to load team members.")); }, [load]);
  useEffect(() => {
    if (!user) return;
    let active = true;
    fetch("/api/attendance/geofence", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d) return;
        setGeofence(d.geofence ?? null);
        setCanEditGeofence(!!d.canEdit);
        setManageableIds(d.manageableIds === null ? null : Array.isArray(d.manageableIds) ? d.manageableIds : []);
      })
      .catch(() => {});
    if (isLeadership(user)) {
      fetch("/api/admin-page-access", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active || !d?.grants) return;
          setPageAccessGrants(d.grants);
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [user]);
  useLiveRefresh(["team"], () => load().catch(() => {}));
  const canManage = !!user && (isLeadership(user) || !!user.manageTeam || hasUserPermission(user, "users:manage") || (!user.roleTitle && creatableRoles(user).length > 0));
  const plan = user?.organization?.subscriptionPlan ?? "starter";
  const maxUsers = plan === "team" ? null : plan === "plus" ? planLimits.plus.User : planLimits.starter.User;
  const atUserLimit = maxUsers !== null && members.length >= maxUsers;
  const eligiblePermissions = user ? assignableStaffPermissions(user) : [];
  const descendants = editing ? reportingBranchIds(editing.id, members) : [];
  const parents = members.filter(m => m.isActive && !descendants.includes(m.id));
  const start = useCallback((member?: Member) => {
    setEditing(member || null); setFormError(""); setInviteUrl("");
    setForm(member ? { ...empty, scheduleType: member.shiftStart && member.shiftEnd ? "PART_TIME" : "FULL_TIME", shiftStart: member.shiftStart ?? "", shiftEnd: member.shiftEnd ?? "", name: member.name, email: member.email, roleTitle: label(member), departmentName: department(member), reportsToId: member.reportsToId || "", manageTeam: !!member.manageTeam, permissions: member.roleTitle ? member.permissions || [] : permissionsForRole(member.role), hiddenSidebarItems: member.hiddenSidebarItems || [], invite: false } : { ...empty, reportsToId: user?.id || "", permissions: [], hiddenSidebarItems: SIDEBAR_VISIBILITY_FEATURES.map(feature => feature.id) });
    if (member) {
      const rule = resolveUserGeofence(member.id, geofence);
      if (rule?.mode === "exempt") {
        setAttMode("field"); setAttLat(""); setAttLng(""); setAttRadiusMode("50"); setAttCustomRadius("50");
      } else if (rule) {
        const isPreset = RADIUS_PRESETS.includes(rule.radiusMeters as (typeof RADIUS_PRESETS)[number]);
        setAttMode("restricted"); setAttLat(String(rule.latitude)); setAttLng(String(rule.longitude));
        setAttRadiusMode(isPreset ? String(rule.radiusMeters) : "custom"); setAttCustomRadius(String(rule.radiusMeters));
      } else {
        setAttMode("none"); setAttLat(""); setAttLng(""); setAttRadiusMode("50"); setAttCustomRadius("50");
      }
    } else {
      setAttMode("none"); setAttLat(""); setAttLng(""); setAttRadiusMode("50"); setAttCustomRadius("50");
    }
    setOpen(true);
  }, [user?.id, geofence]);
  useEffect(() => {
    if (!canManage || atUserLimit || new URLSearchParams(window.location.search).get("action") !== "add") return;
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled) return;
      start();
      const url = new URL(window.location.href);
      url.searchParams.delete("action");
      window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    });
    return () => { cancelled = true; };
  }, [canManage, atUserLimit, start]);
  async function invite(id: string, memberName?: string, isReset = false) {
    setInviteLoading(true);
    setInviteUrl("");
    setCopied(false);
    setInviteMemberName(memberName || "");
    setInviteTitle(isReset ? "Reset password link" : "Invitation link");
    try {
      const r = await fetch(`/api/users/${id}/invite`, { method: "POST" }); const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Unable to generate invitation."); setInviteUrl(d.inviteUrl);
    } finally {
      setInviteLoading(false);
    }
  }
  async function copyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Select and copy the invitation link.");
    }
  }
  function closeInviteModal() {
    if (inviteLoading) return;
    setInviteUrl("");
    setInviteMemberName("");
    setCopied(false);
  }
  async function fillCurrentLocation() {
    if (!window.isSecureContext) { setFormError("Location requires HTTPS."); return; }
    if (!navigator.geolocation) { setFormError("Location is unavailable in this browser."); return; }
    setAttLocating(true); setFormError("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setAttLat(position.coords.latitude.toFixed(6));
        setAttLng(position.coords.longitude.toFixed(6));
        setAttLocating(false);
      },
      (err) => {
        setFormError(err.code === 1 ? "Location permission denied. Allow location in browser settings." : "Unable to find your current location.");
        setAttLocating(false);
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
  }
  async function save(e: React.FormEvent) {
    e.preventDefault(); setFormError("");
    const showAttConfig = canEditGeofence && (!editing || manageableIds === null || manageableIds.includes(editing.id));
    let restrictedCoords: { latitude: number; longitude: number; radiusMeters: number } | null = null;
    if (showAttConfig && attMode === "restricted") {
      const lat = Number(attLat); const lng = Number(attLng);
      const rad = attRadiusMode === "custom" ? Math.round(Number(attCustomRadius)) : Number(attRadiusMode);
      if (attLat.trim() === "" || attLng.trim() === "" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        setFormError("Enter valid latitude and longitude for Restricted attendance."); return;
      }
      if (!Number.isFinite(rad) || rad < 10 || rad > 50000) {
        setFormError("Enter a valid radius between 10 and 50,000 meters."); return;
      }
      restrictedCoords = { latitude: lat, longitude: lng, radiusMeters: rad };
    }
    setBusy(true);
    try {
      const schedule: AttendanceSchedule = form.scheduleType === "PART_TIME"
        ? { type: "PART_TIME", start: form.shiftStart, end: form.shiftEnd }
        : { type: "FULL_TIME" };
      const payload = { ...(!editing || editing.id !== user?.id || user?.isOwner || user?.role === "FOUNDER_ADMIN" ? { schedule } : {}), name: form.name, email: form.email, roleTitle: form.roleTitle, departmentName: form.departmentName,
        ...(!editing?.isOwner ? { reportsToId: form.reportsToId, manageTeam: form.manageTeam, permissions: form.permissions, hiddenSidebarItems: form.hiddenSidebarItems } : {}),
        ...(!editing ? { invite: form.invite } : {}), password: form.password || (!editing ? crypto.randomUUID() : undefined) };
      const r = await fetch(editing ? `/api/users/${editing.id}` : "/api/users", { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "Unable to save account.");
      const targetId: string | undefined = editing?.id ?? d.user?.id;
      if (showAttConfig && targetId) {
        const shouldPersist = editing ? true : attMode !== "none";
        if (shouldPersist) {
          const base: OfficeGeofence = geofence ?? { enabled: false, latitude: 0, longitude: 0, radiusMeters: 50, exemptUserIds: [], userLocations: {} };
          const nextExempt = base.exemptUserIds.filter(id => id !== targetId);
          const nextUserLocations = { ...base.userLocations };
          if (attMode === "field") { nextExempt.push(targetId); delete nextUserLocations[targetId]; }
          else if (attMode === "restricted" && restrictedCoords) { nextUserLocations[targetId] = restrictedCoords; }
          else { delete nextUserLocations[targetId]; }
          const gRes = await fetch("/api/attendance/geofence", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...base, exemptUserIds: nextExempt, userLocations: nextUserLocations }),
          });
          const gJson = await gRes.json().catch(() => ({}));
          if (!gRes.ok) throw new Error(gJson.error || "Account saved, but unable to save attendance location.");
          if (gJson.geofence) setGeofence(gJson.geofence);
        }
      }
      await load(); setOpen(false);
      if (!editing && form.invite) {
        try { await invite(d.user.id, d.user.name || form.name, false); }
        catch (err) { setError(`Account created. ${err instanceof Error ? err.message : "Unable to generate invitation."} Use Invitation link beside the member to retry.`); }
      }
    } catch (e) { setFormError(e instanceof Error ? e.message : "Unable to save account."); } finally { setBusy(false); }
  }
  async function remove() {
    if (!deleting) return; setBusy(true);
    try { const r = await fetch(`/api/users/${deleting.id}`, { method: "DELETE" }); const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error || "Unable to remove account."); setDeleting(null); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to remove account."); } finally { setBusy(false); }
  }
  const canSetMemberLocation = (m: Member) => canEditGeofence && (manageableIds === null || manageableIds.includes(m.id));
  const attendanceBadge = (m: Member) => {
    const rule = resolveUserGeofence(m.id, geofence);
    const pill = !rule
      ? <span className="inline-flex rounded-full border border-border/70 px-2.5 py-0.5 text-xs text-muted-foreground">Not set</span>
      : rule.mode === "exempt"
        ? <span className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-700">Field work</span>
        : <span className="inline-flex rounded-full bg-indigo-500/15 px-2.5 py-0.5 text-xs font-medium text-indigo-700">Restricted · {rule.radiusMeters}m</span>;
    return canSetMemberLocation(m) ? (
      <button type="button" onClick={() => setLocationTarget(m)} title="Set attendance location" className="cursor-pointer transition hover:opacity-80">
        {pill}
      </button>
    ) : pill;
  };
  const actions = (m: Member) => (canManage && (!m.isOwner || m.id === user?.id)) || canSetMemberLocation(m) ? <span className="inline-flex flex-wrap items-center gap-1.5">
    {canManage && (!m.isOwner || m.id === user?.id) && (
      <button type="button" onClick={() => start(m)} className={`${actionBtn} border-border bg-background text-foreground hover:bg-muted`}>
        <Pencil className="h-3.5 w-3.5" />Edit
      </button>
    )}
    {canSetMemberLocation(m) && (
      <button type="button" onClick={() => setLocationTarget(m)} className={`${actionBtn} border-border bg-background text-foreground hover:bg-muted`}>
        <MapPin className="h-3.5 w-3.5" />Location
      </button>
    )}
    {user && isLeadership(user) && !m.isOwner && m.id !== user.id && (
      <button type="button" onClick={() => setPageAccessTarget(m)} className={`${actionBtn} border-border bg-background text-foreground hover:bg-muted`}>
        <ShieldCheck className="h-3.5 w-3.5" />Page Access
      </button>
    )}
    {canManage && !m.isOwner && (
      <button type="button" onClick={() => void invite(m.id, m.name, m.isActive).catch(e => setError(e.message))} className={`${actionBtn} border-primary/30 bg-primary/5 text-primary hover:bg-primary/10`}>
        <Link2 className="h-3.5 w-3.5" />{m.isActive ? "Reset password link" : "Invitation link"}
      </button>
    )}
    {canManage && isLeadership(user!) && !m.isOwner && m.id !== user?.id && (
      <button type="button" onClick={() => setDeleting(m)} className={`${actionBtn} border-red-200 bg-red-50 text-red-600 hover:bg-red-100`}>
        <Trash2 className="h-3.5 w-3.5" />Delete
      </button>
    )}
  </span> : null;
  return <div className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">Team & Roles</h1>{canManage && <button type="button" className={button} disabled={atUserLimit} title={atUserLimit ? `${plan === "plus" ? "Plus" : "Starter"} plan allows up to ${maxUsers} users. Upgrade to add more.` : undefined} onClick={() => start()}>Add Team Member</button>}</header>
    {canManage && atUserLimit && (
      <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <span>{plan === "plus" ? "Plus" : "Starter"} plan limit reached ({members.length}/{maxUsers} users). Upgrade to {plan === "plus" ? "Team" : "Plus"} to add more team members.</span>
        <Link href="/subscription" className="font-semibold underline">Upgrade plan</Link>
      </div>
    )}
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    <div className="flex gap-3"><div className="flex-1"><SearchBox value={search} onChange={setSearch} label="Search team" placeholder="Name, role or department…" /></div><button className="shrink-0 whitespace-nowrap rounded-lg border border-border bg-background px-4 py-2 text-sm" onClick={() => setTree(!tree)}>{tree ? "List view" : "Tree view"}</button></div>
    {tree ? <TeamOrganizationChart members={members} search={search} currentUserId={user?.id} renderActions={actions} /> : <div className="overflow-x-auto rounded-xl border border-border bg-card"><table className="w-full text-left text-sm"><thead><tr>{["Name", "Role", "Department", "Reports To", "Attendance", "Status", "Actions"].map(t => <th className="p-3" key={t}>{t}</th>)}</tr></thead><tbody>{members.filter(m => matchesSearch(search, m.name, m.email, label(m), department(m))).map(m => <tr className="border-t border-border" key={m.id}><td className="p-3">{m.name}<p className="text-xs text-muted-foreground">{m.email}</p></td><td className="p-3">{label(m)}{m.isOwner && <p className="text-xs text-muted-foreground">Company owner</p>}</td><td className="p-3">{department(m) || "—"}</td><td className="p-3">{m.reportsTo?.name || "—"}</td><td className="p-3">{attendanceBadge(m)}</td><td className="p-3">{m.isActive ? "Active" : "Inactive / invited"}</td><td className="p-3">{actions(m)}</td></tr>)}</tbody></table></div>}
    <Modal open={open} onClose={() => { if (!busy) setOpen(false); }} title={editing ? "Edit team member" : "Add team member"}><form className="space-y-4" onSubmit={save}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Name<input required maxLength={100} className={field} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
        <label className="grid gap-1 text-sm">Email<input required type="email" className={field} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm">Role<input required maxLength={100} placeholder="e.g. Creative Head" className={field} value={form.roleTitle} onChange={e => setForm({ ...form, roleTitle: e.target.value })} /></label>
        <label className="grid gap-1 text-sm">Department<input maxLength={100} placeholder="e.g. Production" className={field} value={form.departmentName} onChange={e => setForm({ ...form, departmentName: e.target.value })} /></label>
      </div>
      {(!editing || editing.id !== user?.id || user?.isOwner || user?.role === "FOUNDER_ADMIN") && <>
        <label className="grid gap-1 text-sm">Employment type
          <select className={field} value={form.scheduleType} onChange={event => setForm({ ...form, scheduleType: event.target.value === "PART_TIME" ? "PART_TIME" : "FULL_TIME" })}>
            <option value="FULL_TIME">Full Time</option>
            <option value="PART_TIME">Part Time</option>
          </select>
        </label>
        {form.scheduleType === "PART_TIME" && <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">Start time (IST)<input type="time" required className={field} value={form.shiftStart} onChange={event => setForm({ ...form, shiftStart: event.target.value })} /></label>
          <label className="grid gap-1 text-sm">End time (IST)<input type="time" required className={field} value={form.shiftEnd} onChange={event => setForm({ ...form, shiftEnd: event.target.value })} /></label>
        </div>}
      </>}
      {!editing?.isOwner && <><label className="grid gap-1 text-sm">Reports To<select required className={field} value={form.reportsToId} onChange={e => setForm({ ...form, reportsToId: e.target.value })}><option value="">Choose reporting person</option>{parents.map(m => <option key={m.id} value={m.id}>{m.name} · {label(m)}</option>)}</select></label><label className="flex gap-2 text-sm"><input type="checkbox" checked={form.manageTeam} onChange={e => setForm({ ...form, manageTeam: e.target.checked })} />Allow team management</label><ModulePermissions available={eligiblePermissions} selected={form.permissions} onChange={permissions => setForm(current => ({ ...current, permissions }))} hiddenSidebarItems={form.hiddenSidebarItems} onHiddenSidebarChange={hiddenSidebarItems => setForm(current => ({ ...current, hiddenSidebarItems }))} /></>}
      {canEditGeofence && (!editing || manageableIds === null || manageableIds.includes(editing.id)) && (
        <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3.5">
          <div className="text-sm font-semibold">Attendance Location</div>
          <div className="grid grid-cols-3 gap-2">
            {([["none", "Not set"], ["restricted", "Restricted"], ["field", "Field work"]] as const).map(([value, lbl]) => (
              <button key={value} type="button" onClick={() => { setAttMode(value); setFormError(""); }} className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${attMode === value ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background hover:bg-muted/40"}`}>{lbl}</button>
            ))}
          </div>
          {attMode === "restricted" && (
            <div className="space-y-2.5">
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="grid gap-1 text-xs text-muted-foreground">Latitude<input type="number" step="any" className={field} value={attLat} onChange={e => setAttLat(e.target.value)} placeholder="e.g. 13.082700" /></label>
                <label className="grid gap-1 text-xs text-muted-foreground">Longitude<input type="number" step="any" className={field} value={attLng} onChange={e => setAttLng(e.target.value)} placeholder="e.g. 80.270700" /></label>
              </div>
              <button type="button" disabled={attLocating || busy} onClick={() => void fillCurrentLocation()} className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold hover:bg-muted/40 disabled:opacity-50"><MapPin className="h-3.5 w-3.5" />{attLocating ? "Getting location…" : "Use my current location"}</button>
              <div className="flex flex-wrap items-center gap-1.5">
                {RADIUS_PRESETS.map(p => <button key={p} type="button" onClick={() => { setAttRadiusMode(String(p)); setAttCustomRadius(String(p)); }} className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${attRadiusMode === String(p) ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}>{p}m</button>)}
                <button type="button" onClick={() => setAttRadiusMode("custom")} className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${attRadiusMode === "custom" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}>Custom</button>
                {attRadiusMode === "custom" && <input type="number" min={10} max={50000} value={attCustomRadius} onChange={e => setAttCustomRadius(e.target.value)} placeholder="Meters" className="w-24 rounded-lg border border-border bg-background px-2 py-1 text-xs" />}
              </div>
            </div>
          )}
        </div>
      )}
      {!editing && <label className="flex gap-2 text-sm"><input type="checkbox" checked={form.invite} onChange={e => setForm({ ...form, invite: e.target.checked })} />Invite staff to set their own password</label>}
      {(editing || !form.invite) && <label className="grid gap-1 text-sm">{editing ? "New password (optional)" : "Password"}<PasswordInput required={!editing} autoComplete="new-password" type="password" minLength={8} className={field} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>}
      {formError && <p role="alert" className="text-sm text-red-600">{formError}</p>}
      <button disabled={busy} className={button}>{busy ? (!editing && form.invite ? "Creating account & link…" : "Saving…") : (!editing && form.invite ? "Create account & invite link" : "Save account")}</button>
    </form></Modal>
    <Modal open={inviteLoading || !!inviteUrl} onClose={closeInviteModal} title={inviteLoading ? "Creating invitation link…" : inviteTitle} subtitle={!inviteLoading && inviteMemberName ? `For ${inviteMemberName}` : undefined} maxWidth="md">
      {inviteLoading ? (
        <div role="status" aria-live="polite" className="flex flex-col items-center justify-center gap-3 py-8 text-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <div>
            <p className="text-sm font-medium text-slate-900">Generating secure link…</p>
            <p className="mt-1 text-xs text-slate-500">Please wait while we create the password setup link.</p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <p>Share this password setup link privately with {inviteMemberName || "your staff member"}. Valid for 7 days.</p>
          </div>
          <input
            readOnly
            aria-label="Staff invitation link"
            className={field}
            value={inviteUrl}
            onFocus={e => e.currentTarget.select()}
          />
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button type="button" onClick={closeInviteModal} className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-slate-50">
              Close
            </button>
            <button type="button" onClick={() => void copyInvite()} className={`${button} inline-flex items-center gap-2`}>
              {copied ? <><Check className="h-4 w-4" />Copied!</> : <><Copy className="h-4 w-4" />Copy link</>}
            </button>
          </div>
        </div>
      )}
    </Modal>
    <Modal open={!!deleting} onClose={() => { if (!busy) setDeleting(null); }} title="Remove team member"><p className="text-sm">Remove {deleting?.name}? Linked CRM records will be preserved. The account will be archived if it has linked records.</p><div className="mt-4 flex gap-3"><button type="button" className={button} disabled={busy} onClick={() => void remove()}>Remove account</button><button type="button" disabled={busy} onClick={() => setDeleting(null)}>Cancel</button></div></Modal>
    {locationTarget && (
      <TeamAttendanceLocationModal
        member={locationTarget}
        geofence={geofence}
        onClose={() => setLocationTarget(null)}
        onSaved={(next) => setGeofence(next)}
      />
    )}
    {pageAccessTarget && (
      <TeamPageAccessModal
        member={pageAccessTarget}
        grants={pageAccessGrants}
        onClose={() => setPageAccessTarget(null)}
        onSaved={(next) => setPageAccessGrants(next)}
      />
    )}
  </div>;
}
