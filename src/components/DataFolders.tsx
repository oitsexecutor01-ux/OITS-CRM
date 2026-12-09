"use client";
import { useLiveRefresh } from "@/components/RealtimeProvider";

import { useEffect, useId, useState } from "react";
import { Folder, FolderPlus, Trash2, Plus, Minus } from "lucide-react";
import { useAuth } from "./AppShell";
import { hasUserPermission } from "@/lib/rbac";

type DataFolder = { id: string; name: string; ownerId: string; owner: { name: string }; _count: { records: number } };

export function DataFolders({ value, onChange, ownOnly = false, disabled = false, refreshKey = 0, onDeleted }: {
  value: string; onChange: (id: string) => void; ownOnly?: boolean; disabled?: boolean; refreshKey?: number; onDeleted?: (ids: string[], count: number) => void;
}) {
  const { user } = useAuth();
  const folderListId = useId();
  const [expanded, setExpanded] = useState(false);
  const [folders, setFolders] = useState<DataFolder[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteMode, setDeleteMode] = useState(false);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useLiveRefresh(["data", "imports", "sheets", "team"], () => setRetry(value => value + 1));
  const showFolders = ownOnly || expanded || deleteMode || creating;
  const canDelete = !ownOnly && !!onDeleted && !!user && hasUserPermission(user, "leads:write");
  const canCreate = !!user && hasUserPermission(user, "imports:write") && hasUserPermission(user, "leads:write");
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/data/folders${ownOnly ? "?own=true" : ""}`, { signal: controller.signal }).then(async res => {
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to load folders.");
      setFolders(json.folders); setError("");
    }).catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [ownOnly, retry, refreshKey]);
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/data/folders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to create folder.");
      setFolders(current => [json.folder, ...current]); onChange(json.folder.id); setName(""); setCreating(false);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to create folder."); }
    finally { setBusy(false); }
  }
  async function removeFolders() {
    if (busy || !selectedIds.length) return;
    const chosen = folders.filter(folder => selectedIds.includes(folder.id));
    if (!window.confirm(`Delete ${chosen.length} selected folder(s) and all Data records inside them?\n\n${chosen.map(folder => folder.name).join(", ")}\n\nThis cannot be undone. Existing companies, contacts and promoted leads will be kept.`)) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/data/folders", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true, folderIds: selectedIds }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to delete folders.");
      const removed = [...selectedIds];
      setFolders(current => current.filter(folder => !removed.includes(folder.id)));
      setSelectedIds([]); setDeleteMode(false); onDeleted?.(removed, json.deletedRecords);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to delete folders."); }
    finally { setBusy(false); }
  }
  return <section aria-label="Data folders" className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
      <h2 className="text-sm font-semibold text-slate-800">{ownOnly ? "Import into folder *" : "Folders"}</h2>
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&>button]:min-h-10 [&>button]:justify-center">
      {canDelete && <button type="button" disabled={disabled || busy || !folders.length} onClick={() => { setDeleteMode(current => !current); setSelectedIds([]); }} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50">{deleteMode ? "Cancel selection" : "Delete folders"}</button>}
      {canCreate && <button type="button" disabled={disabled || busy} onClick={() => setCreating(current => !current)} className="inline-flex items-center gap-2 rounded-lg border border-indigo-200 px-3 py-2 text-xs font-semibold text-indigo-700 disabled:opacity-50"><FolderPlus className="h-4 w-4" />New folder</button>}
      </div>
    </div>
    {creating && <form onSubmit={create} className="flex flex-wrap gap-2">
      <input aria-label="Folder name" autoFocus required maxLength={100} value={name} disabled={disabled || busy} onChange={event => setName(event.target.value)} placeholder="e.g. New folder" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
      <button type="submit" disabled={disabled || busy || !name.trim()} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Creating…" : "Create folder"}</button>
    </form>}
    {error && <p role="alert" className="text-sm text-rose-700">{error} <button type="button" onClick={() => setRetry(current => current + 1)} className="underline">Retry</button></p>}
    {deleteMode && <div className="flex flex-wrap items-center gap-3 text-xs">
      <label className="flex items-center gap-2"><input type="checkbox" disabled={busy || disabled} checked={folders.length > 0 && selectedIds.length === folders.length} onChange={event => setSelectedIds(event.target.checked ? folders.map(folder => folder.id) : [])} />Select all folders</label>
      <button type="button" disabled={busy || disabled || !selectedIds.length} onClick={() => void removeFolders()} className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-3 py-2 font-semibold text-white disabled:opacity-50"><Trash2 className="h-4 w-4" />{busy ? "Deleting…" : `Delete selected folders (${selectedIds.length})`}</button>
    </div>}
    {!ownOnly && <div className="flex items-center gap-2">
      <button type="button" aria-pressed={!value} disabled={disabled || busy} onClick={() => onChange("")} className={`min-h-10 flex-1 rounded-xl border px-3 py-2 text-xs sm:flex-none sm:px-4 sm:text-sm ${!value ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600"}`}>All data</button>
      <button type="button" disabled={disabled || busy} aria-label={showFolders ? "Hide folders" : "Show folders"} aria-expanded={showFolders} aria-controls={folderListId} onClick={() => {
        if (showFolders) { setExpanded(false); setDeleteMode(false); setSelectedIds([]); setCreating(false); }
        else setExpanded(true);
      }} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-700 disabled:opacity-50">{showFolders ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}</button>
    </div>}
    {!showFolders && value && <p className="text-xs text-slate-500">Selected folder: {folders.find(folder => folder.id === value)?.name || "Loading…"}</p>}
    <div id={folderListId} hidden={!showFolders}>
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {folders.map(folder => <div key={folder.id} className="flex min-w-0 items-center gap-2">
        {deleteMode && <input type="checkbox" aria-label={`Select folder ${folder.name}`} disabled={busy || disabled} checked={selectedIds.includes(folder.id)} onChange={event => setSelectedIds(current => event.target.checked ? [...current, folder.id] : current.filter(id => id !== folder.id))} />}
        <button type="button" disabled={disabled || busy} aria-pressed={value === folder.id} onClick={() => onChange(folder.id)} className={`flex min-h-16 min-w-0 w-full items-center gap-2 rounded-xl border px-3 py-3 text-left sm:w-auto sm:gap-3 sm:px-4 disabled:opacity-50 ${value === folder.id ? "border-indigo-500 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
        <Folder className="h-4 w-4 shrink-0 sm:h-5 sm:w-5" /><span className="min-w-0"><span title={folder.name} className="block truncate text-xs font-semibold sm:text-sm">{folder.name}</span><span className="block text-[11px] sm:text-xs">{folder._count.records} records{folder.ownerId !== user?.id ? ` · ${folder.owner.name}` : ""}</span></span>
      </button></div>)}
    </div>
    {loading ? <p className="text-xs text-slate-500">Loading folders…</p> : !folders.length && !error && <p className="text-xs text-slate-500">{ownOnly ? "Create a folder, then choose your file to import." : "No folders yet. Create one to organize bulk uploads."}</p>}
    </div>
    {ownOnly && <p className="text-xs text-slate-500">Choose your folder before uploading. Your reporting managers can view the folder and its data.</p>}
  </section>;
}
