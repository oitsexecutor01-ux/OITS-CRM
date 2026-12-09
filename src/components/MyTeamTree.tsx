"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, GitBranch, Search, Users } from "lucide-react";
import type { Department, OrgRole, UserRole } from "@prisma/client";
import { departmentDisplayName, ORG_LABELS } from "@/lib/organization";
import { ROLE_LABELS } from "@/lib/rbac";

export interface TeamMember {
  roleTitle?: string | null; departmentName?: string | null; isOwner?: boolean; manageTeam?: boolean; permissions?: string[];
  id: string;
  name: string;
  email: string;
  role: UserRole;
  orgRole: OrgRole | null;
  department: Department | null;
  division: string | null;
  reportsToId: string | null;
  reportsTo: { name: string } | null;
  isActive: boolean;
}

type Person = Pick<TeamMember, "id" | "name" | "email" | "role" | "orgRole" | "roleTitle">;
type Branch = { member: TeamMember; children: Branch[]; matches: boolean };
const roleLabel = (person: Person) => person.roleTitle || (person.orgRole ? ORG_LABELS[person.orgRole] : ROLE_LABELS[person.role]);
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();

export function MyTeamTree({ profile, members }: { profile: Person; members: TeamMember[] }) {
  const [search, setSearch] = useState("");
  const [directOnly, setDirectOnly] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const query = search.trim().toLowerCase();
  const directCount = members.filter(member => member.reportsToId === profile.id).length;

  const branches = useMemo(() => {
    const included = members.filter(member => member.id !== profile.id && (!directOnly || member.reportsToId === profile.id));
    const byId = new Map(included.map(member => [member.id, member]));
    const children = new Map<string, TeamMember[]>();
    for (const member of included) {
      if (!member.reportsToId) continue;
      const siblings = children.get(member.reportsToId) || [];
      siblings.push(member);
      children.set(member.reportsToId, siblings);
    }
    const visited = new Set<string>();
    const build = (member: TeamMember): Branch | null => {
      if (visited.has(member.id)) return null;
      visited.add(member.id);
      const descendants = (children.get(member.id) || []).map(build).filter((child): child is Branch => child !== null);
      const matches = !query || [member.name, member.email, roleLabel(member), departmentDisplayName(member), member.division, member.reportsTo?.name]
        .some(value => value?.toLowerCase().includes(query));
      return matches || descendants.length ? { member, children: descendants, matches } : null;
    };
    const forest: Branch[] = [];
    // Keep members visible if their reporting manager has been archived.
    for (const member of included.filter(member => !member.reportsToId || !byId.has(member.reportsToId))) {
      const branch = build(member);
      if (branch) forest.push(branch);
    }
    for (const member of included) {
      if (visited.has(member.id)) continue;
      const branch = build(member);
      if (branch) forest.push(branch);
    }
    return forest;
  }, [members, profile.id, directOnly, query]);

  const toggle = (id: string) => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const renderBranch = ({ member, children, matches }: Branch) => {
    const expanded = !!query || !collapsed.has(member.id);
    const hasChildren = children.length > 0;
    return (
      <li key={member.id} className="relative pt-3 before:absolute before:-left-2 before:top-9 before:h-px before:w-2 before:bg-slate-200 sm:before:-left-6 sm:before:w-6">
        <div className={`relative rounded-xl border p-3 transition sm:p-4 ${query && matches ? "border-indigo-300 bg-indigo-50/60" : "border-slate-200 bg-white hover:border-indigo-200"}`}>
          <div className="flex items-start gap-3">
            <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${hasChildren ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-600"}`} aria-hidden="true">{initials(member.name)}</div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="break-words text-sm font-semibold text-slate-900">{member.name}</span>
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${member.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}><span className={`h-1.5 w-1.5 rounded-full ${member.isActive ? "bg-emerald-500" : "bg-slate-400"}`} />{member.isActive ? "Active" : "Inactive"}</span>
              </div>
              <p className="mt-1 text-xs font-medium text-indigo-600">{roleLabel(member)}</p>
              <p className="mt-1 break-all text-xs text-slate-500">{member.email}</p>
              {(member.departmentName || member.department || member.division) && <p className="mt-1 text-xs text-slate-500">{[departmentDisplayName(member), member.division].filter(Boolean).join(" · ")}</p>}
              {member.reportsToId === profile.id && <span className="mt-2 inline-block text-[10px] font-medium text-slate-400">Direct report</span>}
              {member.reportsToId !== profile.id && !members.some(person => person.id === member.reportsToId) && <p className="mt-2 text-[10px] text-slate-400">Reports to {member.reportsTo?.name || "unavailable manager"}</p>}
            </div>
            {hasChildren && (
              <button type="button" onClick={() => toggle(member.id)} disabled={!!query} aria-expanded={expanded} aria-controls={`team-children-${member.id}`} aria-label={`${expanded ? "Collapse" : "Expand"} ${member.name}'s team`}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-600 hover:border-indigo-300 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:opacity-50">
                {children.length}{expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
        </div>
        {hasChildren && <ul id={`team-children-${member.id}`} hidden={!expanded} className="ml-2 border-l border-slate-200 pl-2 sm:ml-6 sm:pl-6">{children.map(renderBranch)}</ul>}
      </li>
    );
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 font-semibold text-slate-900"><Users className="h-5 w-5 text-indigo-600" aria-hidden="true" />My Team</h2>
            <p className="mt-1 text-sm text-slate-500">Your team, connected by reporting hierarchy.</p>
          </div>
          <span className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700">{members.length} total · {directCount} direct</span>
        </div>
        {members.length > 0 && (
          <>
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" aria-hidden="true" />
                <input type="search" value={search} onChange={event => setSearch(event.target.value)} aria-label="Search my team" placeholder="Search name, email, role or department…" className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none" />
              </div>
              <select value={directOnly ? "direct" : "all"} onChange={event => setDirectOnly(event.target.value === "direct")} aria-label="Filter team members" className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none">
                <option value="all">Full team tree</option><option value="direct">Direct reports only</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 text-slate-400"><GitBranch className="h-3.5 w-3.5" aria-hidden="true" />{query ? "Matching members shown with their reporting path" : "Follow each branch to see who reports to whom"}</span>
              <div className="flex gap-3">
                <button type="button" onClick={() => setCollapsed(new Set())} disabled={!!query || directOnly} className="font-medium text-indigo-600 hover:underline disabled:opacity-40">Expand all</button>
                <button type="button" onClick={() => setCollapsed(new Set(members.map(member => member.id)))} disabled={!!query || directOnly} className="font-medium text-slate-500 hover:underline disabled:opacity-40">Collapse all</button>
              </div>
            </div>
          </>
        )}
      </div>
      <div className="border-t border-slate-100 bg-slate-50/70 p-4 sm:p-6">
        <div className="flex items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-sm font-bold text-white" aria-hidden="true">{initials(profile.name)}</div>
          <div className="min-w-0 flex-1"><p className="break-words text-sm font-bold text-slate-900">{profile.name} <span className="ml-1 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600">You</span></p><p className="mt-1 text-xs text-indigo-600">{roleLabel(profile)}</p></div>
        </div>
        {branches.length ? <ul aria-label="Team reporting hierarchy" className="ml-2 border-l border-slate-200 pl-2 sm:ml-6 sm:pl-6">{branches.map(renderBranch)}</ul>
          : <p role="status" className="py-8 text-center text-sm text-slate-500">{members.length ? "No members match your search or filter." : "No team members report to you yet."}</p>}
      </div>
    </section>
  );
}
