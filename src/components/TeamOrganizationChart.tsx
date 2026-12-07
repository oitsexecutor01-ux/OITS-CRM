"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, GitBranch, Minus, Plus, Scan, X } from "lucide-react";
import type { TeamMember } from "@/components/MyTeamTree";
import { DEPARTMENT_LABELS, ORG_LABELS } from "@/lib/organization";
import { ROLE_LABELS } from "@/lib/rbac";
import { matchesSearch } from "@/lib/search";

type Branch = { member: TeamMember; children: Branch[]; matches: boolean };
type Props = {
  members: TeamMember[];
  search: string;
  currentUserId?: string;
  renderActions: (member: TeamMember) => ReactNode;
};
const roleLabel = (member: TeamMember) => member.orgRole ? ORG_LABELS[member.orgRole] : ROLE_LABELS[member.role];

export function TeamOrganizationChart({ members, search, currentUserId, renderActions }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [viewportWidth, setViewportWidth] = useState(900);
  const viewport = useRef<HTMLDivElement>(null);
  const searching = !!search.trim();
  useEffect(() => {
    if (!viewport.current) return;
    const observer = new ResizeObserver(entries => {
      const width = entries[0]?.contentRect.width;
      if (width) setViewportWidth(width);
    });
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);
  const forest = useMemo(() => {
    const ids = new Set(members.map(member => member.id));
    const byParent = new Map<string, TeamMember[]>();
    for (const member of members) {
      if (!member.reportsToId) continue;
      const siblings = byParent.get(member.reportsToId) || [];
      siblings.push(member);
      byParent.set(member.reportsToId, siblings);
    }
    const visited = new Set<string>();
    const build = (member: TeamMember): Branch | null => {
      if (visited.has(member.id)) return null;
      visited.add(member.id);
      const children = (byParent.get(member.id) || []).map(build).filter((branch): branch is Branch => !!branch);
      const matches = matchesSearch(search, member.name, member.email, roleLabel(member), member.department ? DEPARTMENT_LABELS[member.department] : "", member.division, member.reportsTo?.name, member.isActive ? "Active" : "Inactive");
      return matches || children.length ? { member, children, matches } : null;
    };
    const roots: Branch[] = [];
    for (const member of members.filter(member => !member.reportsToId || !ids.has(member.reportsToId))) {
      const branch = build(member);
      if (branch) roots.push(branch);
    }
    // Also tolerate an incomplete or cyclic legacy reporting hierarchy.
    for (const member of members) {
      if (visited.has(member.id)) continue;
      const branch = build(member);
      if (branch) roots.push(branch);
    }
    return roots;
  }, [members, search]);

  const toggle = (id: string) => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const layout = useMemo(() => {
    const nodeWidth = 160;
    const nodeHeight = 106;
    const rowHeight = 140;
    const gap = 28;
    const widths = new Map<string, number>();
    const shownChildren = (branch: Branch) => searching || !collapsed.has(branch.member.id) ? branch.children : [];
    const measure = (branch: Branch): number => {
      const children = shownChildren(branch);
      const width = Math.max(nodeWidth, children.reduce((sum, child) => sum + measure(child), 0) + Math.max(0, children.length - 1) * gap);
      widths.set(branch.member.id, width);
      return width;
    };
    forest.forEach(measure);
    const nodes: { branch: Branch; x: number; y: number }[] = [];
    const edges: { id: string; path: string }[] = [];
    let maxDepth = 0;
    const position = (branch: Branch, left: number, depth: number) => {
      const width = widths.get(branch.member.id)!;
      const center = left + width / 2;
      const y = 24 + depth * rowHeight;
      nodes.push({ branch, x: center - nodeWidth / 2, y });
      maxDepth = Math.max(maxDepth, depth);
      const children = shownChildren(branch);
      const childrenWidth = children.reduce((sum, child) => sum + widths.get(child.member.id)!, 0) + Math.max(0, children.length - 1) * gap;
      let childLeft = left + (width - childrenWidth) / 2;
      for (const child of children) {
        const childCenter = childLeft + widths.get(child.member.id)! / 2;
        const fromY = y + nodeHeight;
        const toY = y + rowHeight;
        const middleY = (fromY + toY) / 2;
        const direction = childCenter > center ? 1 : -1;
        const radius = Math.min(10, Math.abs(childCenter - center) / 2);
        const path = Math.abs(childCenter - center) < 1
          ? `M ${center} ${fromY} V ${toY}`
          : `M ${center} ${fromY} V ${middleY - radius} Q ${center} ${middleY} ${center + direction * radius} ${middleY} H ${childCenter - direction * radius} Q ${childCenter} ${middleY} ${childCenter} ${middleY + radius} V ${toY}`;
        edges.push({ id: child.member.id, path });
        position(child, childLeft, depth + 1);
        childLeft += widths.get(child.member.id)! + gap;
      }
    };
    let left = 24;
    for (const root of forest) {
      position(root, left, 0);
      left += widths.get(root.member.id)! + gap;
    }
    return { nodes, edges, width: Math.max(212, left - gap + 24), height: 48 + maxDepth * rowHeight + nodeHeight, nodeWidth, nodeHeight };
  }, [forest, collapsed, searching]);

  const fitScale = Math.max(0.25, Math.min(1, (viewportWidth - 32) / layout.width, 560 / layout.height));
  const scale = zoom ?? fitScale;
  const selected = members.find(member => member.id === selectedId);
  const control = "inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-40";

  return (
    <section aria-label="Team organization tree" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold text-slate-800"><GitBranch className="h-4 w-4 text-indigo-600" aria-hidden="true" />Team Tree</p>
          <p className="mt-1 text-xs text-slate-400">{searching ? "Search matches and their reporting paths" : "Select a member for details. Use the arrow to open or close a branch."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setCollapsed(new Set())} disabled={searching} className={control}>Expand all</button>
          <button type="button" onClick={() => setCollapsed(new Set(members.map(member => member.id)))} disabled={searching} className={control}>Collapse all</button>
          <div role="group" aria-label="Tree zoom" className="flex items-center gap-1">
            <button type="button" aria-label="Zoom out" disabled={scale <= 0.25} onClick={() => setZoom(Math.max(0.25, scale - 0.15))} className={control}><Minus className="h-3.5 w-3.5" /></button>
            <span aria-live="polite" className="w-10 text-center text-[11px] text-slate-500">{Math.round(scale * 100)}%</span>
            <button type="button" aria-label="Zoom in" disabled={scale >= 1.5} onClick={() => setZoom(Math.min(1.5, scale + 0.15))} className={control}><Plus className="h-3.5 w-3.5" /></button>
            <button type="button" onClick={() => { setZoom(null); viewport.current?.scrollTo({ top: 0, left: 0 }); }} className={control}><Scan className="h-3.5 w-3.5" />Fit</button>
          </div>
        </div>
      </div>
      <div ref={viewport} tabIndex={0} role="region" aria-label="Scrollable reporting hierarchy" className="overflow-auto focus-visible:outline-2 focus-visible:outline-indigo-500"
        style={{ height: Math.min(640, Math.max(340, layout.height * scale + 32)), backgroundColor: "var(--background)", backgroundImage: "radial-gradient(var(--border) 0.6px, transparent 0.6px)", backgroundSize: "18px 18px" }}>
        {forest.length ? <div style={{ position: "relative", width: Math.max(viewportWidth, layout.width * scale + 32), height: layout.height * scale + 32 }}>
          <div style={{ position: "absolute", left: Math.max(16, (viewportWidth - layout.width * scale) / 2), top: 16, width: layout.width, height: layout.height, transform: `scale(${scale})`, transformOrigin: "top left" }}>
            <svg width={layout.width} height={layout.height} viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
              {layout.edges.map(edge => <path key={edge.id} d={edge.path} fill="none" stroke="var(--muted-foreground)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />)}
            </svg>
            {layout.nodes.map(({ branch: { member, children, matches }, x, y }) => {
              const expanded = searching || !collapsed.has(member.id);
              const initials = member.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase();
              const current = member.id === currentUserId;
              const highlighted = selectedId === member.id || (searching && matches);
              return <div key={member.id} style={{ position: "absolute", left: x, top: y, width: layout.nodeWidth, height: layout.nodeHeight, display: "flex", flexDirection: "column", alignItems: "center" }}>
                <button type="button" onClick={() => setSelectedId(member.id)} aria-pressed={selectedId === member.id}
                  title={`${member.name} · ${roleLabel(member)} · ${member.email}${member.reportsTo?.name ? ` · Reports to ${member.reportsTo.name}` : ""}`}
                  className="group flex w-full flex-col items-center rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-500">
                  <span className={`relative flex h-10 w-10 items-center justify-center rounded-full border-[3px] border-white text-xs font-bold ring-1 ${current ? "bg-indigo-600 text-white ring-indigo-300" : "bg-slate-100 text-slate-600 ring-slate-300"}`} aria-hidden="true">
                    {initials}<span className={`absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-white ${member.isActive ? "bg-emerald-500" : "bg-slate-400"}`} />
                  </span>
                  <span className={`mt-1.5 flex h-9 w-full flex-col justify-center rounded-[18px] border bg-white px-2 text-center transition group-hover:border-indigo-400 ${highlighted ? "border-indigo-500 ring-2 ring-indigo-100" : current ? "border-indigo-300" : "border-slate-300"}`}>
                    <span className="block truncate text-xs font-semibold text-slate-900">{member.name}{current ? " (You)" : ""}</span>
                    <span className="mt-0.5 block truncate text-[10px] text-slate-500">{roleLabel(member)}</span>
                  </span>
                  <span className="sr-only">{member.isActive ? "Active" : "Inactive"}{member.reportsTo?.name ? `, reports to ${member.reportsTo.name}` : ""}</span>
                </button>
                {children.length > 0 && <button type="button" onClick={() => toggle(member.id)} disabled={searching} aria-expanded={expanded} aria-label={`${expanded ? "Collapse" : "Expand"} ${member.name}'s team`}
                  className="mt-1 flex h-5 items-center gap-1 rounded-full border border-slate-200 bg-white px-2 text-[10px] font-medium text-slate-500 hover:border-indigo-300 disabled:opacity-50">
                  {children.length}{expanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                </button>}
              </div>;
            })}
          </div>
        </div> : <p role="status" className="p-8 text-center text-sm text-slate-500">No team members match your search.</p>}
      </div>
      {selected && <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 bg-white p-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">{selected.name} <span className="ml-1 text-xs font-normal text-indigo-600">{roleLabel(selected)}</span></p>
          <p className="mt-1 break-all text-xs text-slate-500">{selected.email}</p>
          <p className="mt-1 text-xs text-slate-400">{[selected.department ? DEPARTMENT_LABELS[selected.department] : "", selected.division, selected.reportsTo?.name ? `Reports to ${selected.reportsTo.name}` : "", selected.isActive ? "Active" : "Inactive"].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex items-center gap-3">{renderActions(selected)}<button type="button" onClick={() => setSelectedId(null)} aria-label="Close member details" className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-50"><X className="h-4 w-4" /></button></div>
      </div>}
    </section>
  );
}
