"use client";

type Props = {
  available: readonly string[];
  selected: readonly string[];
  onChange: (permissions: string[]) => void;
};

export function ModulePermissions({ available, selected, onChange }: Props) {
  const standardActions = ["read", "write", "delete"];
  const standardPermissions = available.filter(permission => standardActions.includes(permission.split(":")[1]));
  const additionalPermissions = available.filter(permission => !standardPermissions.includes(permission));
  const groups = [
    { label: "Select All", keys: available },
    ...standardActions.map(action => ({
      label: `${action[0].toUpperCase()}${action.slice(1)} All`,
      keys: available.filter(permission => permission.split(":")[1] === action),
    })),
  ];

  function toggle(keys: readonly string[], checked: boolean) {
    const group = new Set(keys);
    onChange(checked ? [...new Set([...selected, ...keys])] : selected.filter(permission => !group.has(permission)));
  }

  function renderPermission(permission: string) {
    return (
      <label className="flex items-center gap-2 text-xs" key={permission}>
        <input type="checkbox" checked={selected.includes(permission)}
          onChange={event => toggle([permission], event.target.checked)} />
        {permission.replaceAll(":", " · ").replaceAll("_", " ")}
      </label>
    );
  }

  return (
    <fieldset className="min-w-0 rounded-lg border border-border p-3">
      <legend className="text-sm">Module permissions</legend>
      <p className="mb-3 text-xs text-muted-foreground">These actions apply within this member’s reporting branch.</p>
      <div className="mb-3 grid grid-cols-2 gap-2 border-b border-border pb-3">
        {groups.map(({ label, keys }) => {
          const count = keys.filter(key => selected.includes(key)).length;
          const all = keys.length > 0 && count === keys.length;
          const mixed = count > 0 && !all;
          return (
            <label key={label} className="flex items-center gap-2 rounded-lg bg-muted/60 px-2.5 py-2 text-xs font-semibold">
              <input type="checkbox" checked={all} disabled={!keys.length}
                ref={node => { if (node) node.indeterminate = mixed; }}
                onChange={event => toggle(keys, event.target.checked)} />
              {label}
            </label>
          );
        })}
      </div>
      {standardPermissions.length > 0 && (
        <div className="max-h-64 overflow-y-auto overscroll-contain">
          <div className="grid gap-2 sm:grid-cols-2">{standardPermissions.map(renderPermission)}</div>
        </div>
      )}
      {additionalPermissions.length > 0 && (
        <fieldset className="mt-3 min-w-0 rounded-lg border border-border bg-muted/30 p-3">
          <legend className="px-1 text-xs font-semibold">Additional permissions</legend>
          <div className="grid gap-2 sm:grid-cols-2">{additionalPermissions.map(renderPermission)}</div>
        </fieldset>
      )}
      {!available.length && <p className="text-xs text-muted-foreground">No permissions available to assign.</p>}
    </fieldset>
  );
}
