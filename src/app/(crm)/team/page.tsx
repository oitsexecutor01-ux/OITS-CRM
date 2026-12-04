"use client";

import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";

import { useCallback, useEffect, useState } from "react";
import type { Department, OrgRole, UserRole } from "@prisma/client";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { creatableRoles, DEPARTMENT_DIVISIONS, DEPARTMENT_LABELS, ORG_LABELS, ORG_ROLES, isLowerRole } from "@/lib/organization";
import { ROLE_LABELS } from "@/lib/rbac";

type Member = { id: string; name: string; email: string; role: UserRole; orgRole: OrgRole | null; department: Department | null; division: string | null; reportsToId: string | null; reportsTo: { name: string } | null; isActive: boolean };
const field = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";
const action = "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
const empty = { name: "", email: "", password: "", orgRole: "" as OrgRole | "", department: "" as Department | "", reportsToId: "", division: "", legacyRole: "" as UserRole | "" };

export default function TeamPage() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");
  const [deleting, setDeleting] = useState<Member | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [editing, setEditing] = useState<Member | null>(null);
  const [form, setForm] = useState(empty);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const roles = user ? creatableRoles(user) : [];
  const founder = user?.role === "FOUNDER_ADMIN" && (!user.orgRole || user.orgRole === "FOUNDER");
  const converting = !!editing && !editing.orgRole && founder;
  const chosenRoles = converting ? ORG_ROLES : roles;
  const selectedParent = members.find(member => member.id === form.reportsToId) || user;
  const parentDepartment = form.department || selectedParent?.department;
  const reportingMembers = members.filter(member => member.isActive && member.id !== editing?.id && form.orgRole && isLowerRole(member, form.orgRole));
  const divisions = form.orgRole === "EXECUTIVE" && parentDepartment ? DEPARTMENT_DIVISIONS[parentDepartment] : undefined;
  const load = useCallback(async () => {
    const response = await fetch("/api/users", { cache: "no-store" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to load your team.");
    setMembers(data.users);
    setLoading(false);
  }, []);
  useEffect(() => { if (user) void Promise.resolve().then(load).catch(err => setError(err.message)); }, [user, load]);

  function start(member?: Member) {
    setEditing(member || null);
    setForm(member ? { ...empty, name: member.name, email: member.email, legacyRole: member.role } : { ...empty, orgRole: roles[0] || "", reportsToId: user?.id || "" });
    setFormError("");
    setOpen(true);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFormError("");
    const response = await fetch(editing ? `/api/users/${editing.id}` : "/api/users", {
      method: editing ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name, email: form.email, password: form.password || undefined, orgRole: form.orgRole || undefined,
        department: form.department || undefined, division: form.division || undefined,
        ...(!editing ? { reportsToId: form.reportsToId || user?.id } : {}),
        ...(converting && !form.orgRole && form.legacyRole ? { role: form.legacyRole } : {}), ...(converting && form.orgRole ? { reportsToId: form.reportsToId || null } : {}),
      }),
    }).then(async res => ({ ok: res.ok, data: await res.json() })).catch(() => ({ ok: false, data: { error: "Unable to save this account." } }));
    setBusy(false);
    if (!response.ok) { setFormError(response.data.error); return; }
    setOpen(false);
    await load().catch(err => setError(err.message));
  }

  async function toggle(member: Member) {
    try {
      const res = await fetch(`/api/users/${member.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: !member.isActive }),
      });
      if (!res.ok) throw new Error((await res.json()).error || "Unable to update this account.");
      setError("");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to update this account."); }
  }

  async function remove() {
    if (!deleting) return;
    setBusy(true);
    setDeleteError("");
    setNotice("");
    setError("");
    try {
      const response = await fetch(`/api/users/${deleting.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to delete this account.");
      setMembers(current => current.filter(member => member.id !== deleting.id));
      setNotice(result.archived
        ? `${deleting.name}'s account was archived. Linked records were kept.`
        : `${deleting.name}'s account was deleted.`);
      setDeleting(null);
      await load().catch(err => setError(err.message));
    } catch (err) { setDeleteError(err instanceof Error ? err.message : "Unable to delete this account."); }
    finally { setBusy(false); }
  }

  const visibleMembers = members.filter(member => matchesSearch(search, member.name, member.email, member.orgRole ? ORG_LABELS[member.orgRole] : ROLE_LABELS[member.role], member.department ? DEPARTMENT_LABELS[member.department] : "", member.division, member.reportsTo?.name, member.isActive ? "Active" : "Inactive"));
  return <div className="space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold text-slate-900">Team & Roles</h1>
      {roles.length > 0 && <button className={`${action} inline-flex items-center gap-2`} onClick={() => start()}><Plus size={16} /> Add Team Member</button>}
    </header>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    <SearchBox value={search} onChange={setSearch} label="Search team" placeholder="Name, email, role, department or reporting person…" />
    <div className="overflow-x-auto rounded-xl border bg-white">
      <table className="w-full whitespace-nowrap text-left text-sm">
        <thead className="bg-slate-50 text-slate-600"><tr>{["Name", "Role", "Department", "Reports To", "Status", "Actions"].map(label => <th key={label} className="p-3">{label}</th>)}</tr></thead>
        <tbody>{loading && !error && <tr><td colSpan={6} className="p-4 text-slate-500">Loading team members…</td></tr>}{visibleMembers.map(member => {
          const canEdit = founder || member.reportsToId === user?.id;
          return <tr key={member.id} className="border-t">
            <td className="p-3 font-medium">{member.name}<div className="text-xs font-normal text-slate-500">{member.email}</div></td>
            <td className="p-3">{member.orgRole ? ORG_LABELS[member.orgRole] : ROLE_LABELS[member.role]}</td>
            <td className="p-3">{member.department ? DEPARTMENT_LABELS[member.department] : "—"}{member.division && <div className="text-xs text-slate-500">{member.division}</div>}</td>
            <td className="p-3">{member.reportsTo?.name || "—"}</td>
            <td className="p-3">{member.isActive ? "Active" : "Inactive"}</td>
            <td className="space-x-3 p-3">{canEdit && <button aria-label={`Edit ${member.name}`} className="text-indigo-700" onClick={() => start(member)}><Pencil size={16} /></button>}{canEdit && member.id !== user?.id && <button className="text-slate-600 underline" onClick={() => void toggle(member)}>{member.isActive ? "Deactivate" : "Activate"}</button>}{founder && member.id !== user?.id && <button aria-label={`Delete ${member.name}`} className="text-rose-600" onClick={() => { setDeleteError(""); setDeleting(member); }}><Trash2 size={16} /></button>}</td>
          </tr>;
        })}{!loading && !error && visibleMembers.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-slate-500">No team members match your search.</td></tr>}</tbody>
      </table>
    </div>
    <Modal open={open} onClose={() => setOpen(false)} title={editing ? "Edit account" : "Add team member"}>
      <form onSubmit={save} className="space-y-4">
        <label className="grid gap-1 text-sm">Name<input className={field} required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
        <label className="grid gap-1 text-sm">Email<input className={field} required type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
        <label className="grid gap-1 text-sm">{editing ? "New password (optional)" : "Password"}<input className={field} required={!editing} minLength={6} type="password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
        {(!editing || converting) && <label className="grid gap-1 text-sm">Role<select className={field} required={!editing} value={form.orgRole} onChange={e => setForm({ ...form, orgRole: e.target.value as OrgRole, department: "", reportsToId: converting ? "" : user?.id || "", division: "" })}><option value="">{converting ? "Keep existing role" : "Choose a role"}</option>{chosenRoles.map(role => <option key={role} value={role}>{ORG_LABELS[role]}</option>)}</select></label>}
        {converting && !form.orgRole && editing?.id !== user?.id && <label className="grid gap-1 text-sm">Current CRM role<select className={field} value={form.legacyRole} onChange={e => setForm({ ...form, legacyRole: e.target.value as UserRole })}>{Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
        {(!editing || converting) && form.orgRole && <label className="grid gap-1 text-sm">Department<select required={form.orgRole === "MANAGER"} className={field} value={form.department} onChange={e => setForm({ ...form, department: e.target.value as Department })}><option value="">Choose a department</option>{Object.entries(DEPARTMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>}
        {(!editing || converting) && form.orgRole && !["FOUNDER", "CEO", "DIRECTOR"].includes(form.orgRole) && <label className="grid gap-1 text-sm">Reports To<select required className={field} value={form.reportsToId} onChange={e => setForm({ ...form, reportsToId: e.target.value, department: "", division: "" })}><option value="">Choose a reporting person</option>{reportingMembers.map(member => <option key={member.id} value={member.id}>{member.name} · {member.orgRole ? ORG_LABELS[member.orgRole] : ROLE_LABELS[member.role]}</option>)}</select></label>}
        {divisions && <label className="grid gap-1 text-sm">Division<select className={field} value={form.division} onChange={e => setForm({ ...form, division: e.target.value })}><option value="">Whole department</option>{divisions.map(division => <option key={division}>{division}</option>)}</select></label>}
        {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
        <button className={action} disabled={busy}>{busy ? "Saving…" : "Save account"}</button>
      </form>
    </Modal>
    <Modal open={!!deleting} onClose={() => { if (!busy) setDeleting(null); }} title="Delete account">
      <p className="text-sm text-slate-700">Remove {deleting?.name} from Team &amp; Roles? Accounts with linked records are archived and lose sign-in access. Accounts with no linked records are permanently deleted.</p>
      {deleteError && <p role="alert" className="mt-3 text-sm text-red-700">{deleteError}</p>}
      <div className="mt-4 flex justify-end gap-3">
        <button className={field + " w-auto"} disabled={busy} onClick={() => setDeleting(null)}>Cancel</button>
        <button className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={() => void remove()}>{busy ? "Deleting…" : "Delete account"}</button>
      </div>
    </Modal>
  </div>;
}
