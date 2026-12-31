"use client";

import { SIDEBAR_VISIBILITY_FEATURES } from "@/lib/sidebar-features";

type Props = {
  available: readonly string[];
  selected: readonly string[];
  onChange: (permissions: string[]) => void;
  hiddenSidebarItems?: readonly string[];
  onHiddenSidebarChange?: (hidden: string[]) => void;
};

const HIDDEN_PERMISSIONS = new Set([
  "appointments:read",
  "appointments:write",
  "appointments:delete",
  "services:delete",
  "attendance:delete",
  "dashboard:delete",
]);

const FINANCE_FULL_ACCESS_PERMISSION = "finance:manage";

const MODULE_LABELS: Record<string, string> = {
  tasks: "Staff Tasks",
  logs: "Daily Logs",
  attendance: "Attendance",
  chat: "OITS Chat",
  notes: "My Notes",
  dashboard: "Dashboard",
  services: "Services",
  assistant: "AI Assistant",
  users: "Team & Users",
  companies: "Campaign",
  contacts: "Contacts",
  leads: "Leads & Data",
  enquiries: "Enquiries",
  clients: "Clients",
  activities: "Activities",
  followups: "Follow-ups",
  reminders: "Reminders",
  imports: "Bulk Import",
  quotations: "Quotations",
  reports: "Reports",
  receipts: "Receipts",
  handoffs: "Handoffs",
  integrations: "Integrations",
  production: "Production",
};

const STANDARD_ACTIONS = ["read", "write", "delete"] as const;
type StandardAction = (typeof STANDARD_ACTIONS)[number];

function formatModuleLabel(moduleKey: string): string {
  return (
    MODULE_LABELS[moduleKey] ||
    moduleKey
      .replaceAll("_", " ")
      .replace(/\b\w/g, (ch) => ch.toUpperCase())
  );
}

export function ModulePermissions({
  available,
  selected,
  onChange,
  hiddenSidebarItems = [],
  onHiddenSidebarChange,
}: Props) {
  const visibleAvailable = available.filter(permission => !HIDDEN_PERMISSIONS.has(permission));
  const canGrantFinanceFullAccess = visibleAvailable.includes(FINANCE_FULL_ACCESS_PERMISSION);
  const selectedSet = new Set(selected);
  const hiddenSet = new Set(hiddenSidebarItems);

  // Build ordered module rows for standard read/write/delete actions.
  const moduleOrder: string[] = [];
  const moduleActions = new Map<string, Partial<Record<StandardAction, string>>>();
  const standardPermissions: string[] = [];

  for (const permission of visibleAvailable) {
    const [mod, action] = permission.split(":");
    if (STANDARD_ACTIONS.includes(action as StandardAction)) {
      standardPermissions.push(permission);
      if (!moduleActions.has(mod)) {
        moduleOrder.push(mod);
        moduleActions.set(mod, {});
      }
      moduleActions.get(mod)![action as StandardAction] = permission;
    }
  }

  const additionalPermissions = visibleAvailable.filter(
    permission => !standardPermissions.includes(permission) && permission !== FINANCE_FULL_ACCESS_PERMISSION
  );

  function toggle(keys: readonly string[], checked: boolean) {
    if (!keys.length) return;
    const group = new Set(keys);
    onChange(checked ? [...new Set([...selected, ...keys])] : selected.filter(permission => !group.has(permission)));
  }

  function toggleSidebarVisibility(id: string, visible: boolean) {
    if (!onHiddenSidebarChange) return;
    const next = new Set(hiddenSidebarItems);
    if (visible) next.delete(id);
    else next.add(id);
    onHiddenSidebarChange([...next]);
  }

  function stateFor(keys: readonly string[]) {
    const count = keys.filter(key => selectedSet.has(key)).length;
    return {
      all: keys.length > 0 && count === keys.length,
      mixed: count > 0 && count < keys.length,
      disabled: keys.length === 0,
    };
  }

  const actionKeys: Record<StandardAction, string[]> = {
    read: standardPermissions.filter(p => p.endsWith(":read")),
    write: standardPermissions.filter(p => p.endsWith(":write")),
    delete: standardPermissions.filter(p => p.endsWith(":delete")),
  };
  const allMatrixState = stateFor(standardPermissions);
  const selectedAdditionalCount = additionalPermissions.filter(p => selectedSet.has(p)).length;

  return (
    <fieldset className="min-w-0 rounded-lg border border-border p-3">
      <legend className="text-sm font-medium">Module permissions</legend>
      <p className="mb-3 text-xs text-muted-foreground">These actions apply within this member’s reporting branch.</p>
      <div className="mb-3 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <span className="font-semibold text-foreground">Always visible (common):</span> Dashboard · Attendance · Staff Tasks · Daily Logs · OITS Chat
      </div>

      <fieldset className="mb-3 min-w-0 rounded-lg border border-border bg-muted/20 p-3">
        <legend className="px-1 text-xs font-semibold">Show in staff sidebar</legend>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-muted-foreground">
            Independent from the permission table below. Selecting &ldquo;All&rdquo; in the table will not change sidebar visibility.
          </p>
          {onHiddenSidebarChange && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-foreground">
              <input
                type="checkbox"
                checked={
                  SIDEBAR_VISIBILITY_FEATURES.every(f => !hiddenSet.has(f.id)) &&
                  (!canGrantFinanceFullAccess || selectedSet.has(FINANCE_FULL_ACCESS_PERMISSION))
                }
                onChange={event => {
                  const checked = event.target.checked;
                  onHiddenSidebarChange(checked ? [] : SIDEBAR_VISIBILITY_FEATURES.map(f => f.id));
                  if (canGrantFinanceFullAccess) {
                    toggle([FINANCE_FULL_ACCESS_PERMISSION], checked);
                  }
                }}
              />
              Select all
            </label>
          )}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {canGrantFinanceFullAccess && (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={selectedSet.has(FINANCE_FULL_ACCESS_PERMISSION)}
                onChange={event => toggle([FINANCE_FULL_ACCESS_PERMISSION], event.target.checked)}
              />
              Finance (Full Access)
            </label>
          )}
          {onHiddenSidebarChange &&
            SIDEBAR_VISIBILITY_FEATURES.map(({ id, label }) => (
              <label key={id} className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={!hiddenSet.has(id)}
                  onChange={event => toggleSidebarVisibility(id, event.target.checked)}
                />
                {label}
              </label>
            ))}
        </div>
      </fieldset>

      {moduleOrder.length > 0 && (
        <div className="max-h-72 overflow-y-auto overscroll-contain rounded-lg border border-border">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 backdrop-blur-xs">
              <tr>
                <th className="px-3 py-2 font-semibold text-foreground">Module</th>
                <th className="px-2 py-2 text-center font-semibold text-foreground">
                  <label className="inline-flex cursor-pointer items-center gap-1" title="Select all read/write/delete">
                    <input
                      type="checkbox"
                      aria-label="Select All"
                      checked={allMatrixState.all}
                      disabled={allMatrixState.disabled}
                      ref={node => { if (node) node.indeterminate = allMatrixState.mixed; }}
                      onChange={event => toggle(standardPermissions, event.target.checked)}
                    />
                    All
                  </label>
                </th>
                {STANDARD_ACTIONS.map(action => {
                  const s = stateFor(actionKeys[action]);
                  const label = `${action[0].toUpperCase()}${action.slice(1)}`;
                  return (
                    <th key={action} className="px-2 py-2 text-center font-semibold text-foreground">
                      <label className="inline-flex cursor-pointer items-center gap-1" title={`${label} All`}>
                        <input
                          type="checkbox"
                          aria-label={`${label} All`}
                          checked={s.all}
                          disabled={s.disabled}
                          ref={node => { if (node) node.indeterminate = s.mixed; }}
                          onChange={event => toggle(actionKeys[action], event.target.checked)}
                        />
                        {label}
                      </label>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {moduleOrder.map(mod => {
                const actions = moduleActions.get(mod)!;
                const rowKeys = STANDARD_ACTIONS.map(a => actions[a]).filter((k): k is string => !!k);
                const rowState = stateFor(rowKeys);
                const label = formatModuleLabel(mod);
                return (
                  <tr key={mod} className="transition-colors hover:bg-muted/30">
                    <td className="px-3 py-1.5 font-medium text-foreground">{label}</td>
                    <td className="px-2 py-1.5 text-center">
                      <input
                        type="checkbox"
                        aria-label={`${label} all actions`}
                        checked={rowState.all}
                        ref={node => { if (node) node.indeterminate = rowState.mixed; }}
                        onChange={event => toggle(rowKeys, event.target.checked)}
                      />
                    </td>
                    {STANDARD_ACTIONS.map(action => {
                      const key = actions[action];
                      return (
                        <td key={action} className="px-2 py-1.5 text-center">
                          {key ? (
                            <input
                              type="checkbox"
                              aria-label={`${label} ${action}`}
                              checked={selectedSet.has(key)}
                              onChange={event => toggle([key], event.target.checked)}
                            />
                          ) : (
                            <span className="text-muted-foreground/50">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {additionalPermissions.length > 0 && (
        <details className="mt-3 rounded-lg border border-border bg-muted/20 p-2.5">
          <summary className="cursor-pointer select-none px-1 text-xs font-semibold text-foreground">
            Advanced permissions ({selectedAdditionalCount}/{additionalPermissions.length})
          </summary>
          <div className="mt-2.5 grid gap-2 px-1 sm:grid-cols-2">
            {additionalPermissions.map(permission => (
              <label className="flex items-center gap-2 text-xs" key={permission}>
                <input
                  type="checkbox"
                  checked={selectedSet.has(permission)}
                  onChange={event => toggle([permission], event.target.checked)}
                />
                {permission.replaceAll(":", " · ").replaceAll("_", " ")}
              </label>
            ))}
          </div>
        </details>
      )}

      {!visibleAvailable.length && <p className="text-xs text-muted-foreground">No permissions available to assign.</p>}
    </fieldset>
  );
}
