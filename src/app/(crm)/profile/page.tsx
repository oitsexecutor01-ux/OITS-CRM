"use client";

import { PasswordInput } from "@/components/PasswordInput";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { useCallback, useEffect, useState } from "react";
import { LockKeyhole, Save, UserRound } from "lucide-react";
import type { Department, OrgRole, UserRole } from "@prisma/client";
import { useAuth } from "@/components/AppShell";
import { departmentDisplayName, roleDisplayName } from "@/lib/organization";
import { MyTeamTree, type TeamMember } from "@/components/MyTeamTree";

interface Profile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  orgRole: OrgRole | null;
  department: Department | null;
  division: string | null;
  isActive: boolean;
  createdAt: string;
  reportsTo: { name: string; role: UserRole; orgRole: OrgRole | null } | null;
}

const roleLabel = (person: { role: UserRole; orgRole: OrgRole | null }) =>
  roleDisplayName(person);

export default function ProfilePage() {
  const { refreshUser } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordNotice, setPasswordNotice] = useState("");
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);

  const load = useCallback(async (signal?: AbortSignal, background = false) => {
    if (!background) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/profile", { cache: "no-store", signal });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to load your profile.");
      if (signal?.aborted) return;
      setProfile(data.profile);
      if (!background) setName(data.profile.name);
      setTeamMembers(data.teamMembers);
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : "Unable to load your profile.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  useLiveRefresh(["team"], signal => load(signal, true));

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (!controller.signal.aborted) return load(controller.signal);
    });
    return () => controller.abort();
  }, [load]);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to save your profile.");
      setProfile(data.profile);
      setName(data.profile.name);
      setNotice("Your profile has been updated.");
      await refreshUser();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save your profile.");
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (changingPassword) return;
    setPasswordError("");
    setPasswordNotice("");
    if (passwords.newPassword !== passwords.confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    setChangingPassword(true);
    try {
      const response = await fetch("/api/profile/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(passwords),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to change your password.");
      setPasswords({ currentPassword: "", newPassword: "", confirmPassword: "" });
      setPasswordNotice("Password changed successfully. Use your new password next time you sign in.");
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : "Unable to change your password.");
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Profile<PageHelp page="profile" /></h1>
        <p className="mt-1 text-sm text-slate-500">Your personal details and organization information.</p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
          {!profile && !loading && <button type="button" onClick={() => void load()} className="ml-3 font-semibold underline">Retry</button>}
        </div>
      )}
      {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">{notice}</div>}

      {loading ? (
        <div role="status" className="rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">Loading your profile…</div>
      ) : profile && (
        <>
          <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white p-6">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <UserRound className="h-8 w-8" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="break-words text-lg font-bold text-slate-900">{profile.name}</h2>
              <p className="break-all text-sm text-slate-500">{profile.email}</p>
              <span className="mt-2 inline-flex rounded-md bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-700">{roleLabel(profile)}</span>
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <form onSubmit={save} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="font-semibold text-slate-900">Personal Details</h2>
              <div>
                <label htmlFor="profile-name" className="mb-1.5 block text-sm font-medium text-slate-700">Full Name</label>
                <input id="profile-name" name="name" autoComplete="name" value={name} onChange={(event) => { setName(event.target.value); setNotice(""); }} required maxLength={100} disabled={saving}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none disabled:opacity-60" />
              </div>
              <div>
                <label htmlFor="profile-email" className="mb-1.5 block text-sm font-medium text-slate-700">Email Address</label>
                <input id="profile-email" type="email" value={profile.email} readOnly className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-600" />
                <p className="mt-2 text-xs text-slate-500">Contact your account administrator to update your login email.</p>
              </div>
              <button type="submit" disabled={saving || !name.trim() || name.trim() === profile.name}
                className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
                <Save className="h-4 w-4" aria-hidden="true" />{saving ? "Saving…" : "Save Changes"}
              </button>
            </form>

            <section className="rounded-2xl border border-slate-200 bg-white p-6">
              <h2 className="font-semibold text-slate-900">Organization Details</h2>
              <dl className="mt-5 space-y-4 text-sm">
                {[
                  ["Role", roleLabel(profile)],
                  ["Department", departmentDisplayName(profile) || "Not assigned"],
                  ["Division", profile.division || "Not assigned"],
                  ["Reports To", profile.reportsTo ? `${profile.reportsTo.name} (${roleLabel(profile.reportsTo)})` : "No reporting manager"],
                  ["Account Status", profile.isActive ? "Active" : "Inactive"],
                  ["Member Since", new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(profile.createdAt))],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs font-medium text-slate-500">{label}</dt>
                    <dd className="mt-1 break-words font-medium text-slate-900">{value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
          <MyTeamTree profile={profile} members={teamMembers} />
          <form onSubmit={changePassword} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
            <div>
              <h2 className="font-semibold text-slate-900">Change Password</h2>
              <p id="password-help" className="mt-1 text-sm text-slate-500">Verify your current password and choose a new password with at least 6 characters.</p>
            </div>
            {passwordError && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{passwordError}</div>}
            {passwordNotice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{passwordNotice}</div>}
            <div className="grid gap-4 sm:grid-cols-3">
              {([
                ["currentPassword", "Current Password", "current-password"],
                ["newPassword", "New Password", "new-password"],
                ["confirmPassword", "Confirm New Password", "new-password"],
              ] as const).map(([field, label, autoComplete]) => (
                <div key={field}>
                  <label htmlFor={field} className="mb-1.5 block text-sm font-medium text-slate-700">{label}</label>
                  <PasswordInput id={field} name={field} type="password" autoComplete={autoComplete} required
                    minLength={field === "currentPassword" ? 1 : 6} maxLength={field === "currentPassword" ? 1024 : 72}
                    aria-describedby="password-help" disabled={changingPassword} value={passwords[field]}
                    onChange={(event) => { setPasswords(previous => ({ ...previous, [field]: event.target.value })); setPasswordError(""); setPasswordNotice(""); }}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none disabled:opacity-60" />
                </div>
              ))}
            </div>
            <button type="submit" disabled={changingPassword}
              className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
              <LockKeyhole className="h-4 w-4" aria-hidden="true" />{changingPassword ? "Updating…" : "Update Password"}
            </button>
          </form>
        </>
      )}
    </div>
  );
}
