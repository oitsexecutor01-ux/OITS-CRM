"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { useCallback, useEffect, useRef, useState } from "react";
import { LockKeyhole, Pin, PinOff, Plus, Search, StickyNote, Trash2, X } from "lucide-react";
import { NOTE_COLORS, type PersonalNoteRow } from "@/lib/personal-notes";
import { formatDate } from "@/lib/utils";
import styles from "./notes.module.css";

async function readResponse(response: Response) {
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || "Unable to save your note. Please try again.");
  return json;
}
const sortNotes = (notes: PersonalNoteRow[]) => [...notes].sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));

export default function MyNotesPage() {
  const [notes, setNotes] = useState<PersonalNoteRow[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<PersonalNoteRow | "new" | null>(null);
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const json = await fetch("/api/notes", { cache: "no-store", signal }).then(readResponse);
      if (!signal?.aborted) { setNotes(sortNotes(json.notes)); setError(""); }
    } catch (error) { if (!signal?.aborted) setError(error instanceof Error ? error.message : "Unable to load notes."); }
    finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useLiveRefresh(["notes"], signal => load(signal));

  useEffect(() => { const controller = new AbortController(); void Promise.resolve().then(() => load(controller.signal)); return () => controller.abort(); }, [load]);
  async function change(note: PersonalNoteRow, remove = false) {
    if (busyIds.includes(note.id)) return;
    if (remove && !window.confirm(`Delete "${note.title || "Untitled note"}"? This permanently removes your personal note.`)) return;
    setBusyIds(current => [...current, note.id]); setError(""); setNotice("");
    try {
      const json = await fetch(`/api/notes/${encodeURIComponent(note.id)}`, {
        method: remove ? "DELETE" : "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ updatedAt: note.updatedAt, ...(remove ? { confirm: true } : { isPinned: !note.isPinned }) }),
      }).then(readResponse);
      setNotes(current => remove ? current.filter(row => row.id !== note.id) : sortNotes(current.map(row => row.id === note.id ? json.note : row)));
      setNotice(remove ? "Note deleted." : note.isPinned ? "Note unpinned." : "Note pinned.");
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to update note."); }
    finally { setBusyIds(current => current.filter(id => id !== note.id)); }
  }
  const matching = notes.filter(note => `${note.title}\n${note.content}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const sections = [{ title: "Pinned", notes: matching.filter(note => note.isPinned) }, { title: "Notes", notes: matching.filter(note => !note.isPinned) }];
  return <div className="mx-auto max-w-6xl space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-bold text-slate-900">My Notes<PageHelp page="notes" /></h1><p className="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><LockKeyhole className="h-3.5 w-3.5" />Only you can see and manage these notes.</p></div>
      <span className="text-xs text-slate-500">{notes.length} personal notes</span>
    </div>
    <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"><Search className="h-4 w-4 shrink-0 text-slate-400" /><input aria-label="Search personal notes" type="search" placeholder="Search your notes…" value={query} onChange={event => setQuery(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm text-slate-700 outline-none" /></label>
    <button type="button" onClick={() => setEditor("new")} className="mx-auto flex min-h-14 w-full max-w-2xl items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-left text-sm font-medium text-slate-500 shadow-sm hover:border-indigo-300"><span>Take a note…</span><Plus className="h-5 w-5 text-indigo-600" /></button>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error} <button type="button" onClick={() => void load()} className="font-semibold underline">Reload notes</button></p>}
    {notice && <p role="status" className="text-sm text-slate-500">{notice}</p>}
    {error && notes.length === 0 ? null : loading ? <p className="py-10 text-center text-sm text-slate-500">Loading your notes…</p> : !matching.length ? <div className="py-16 text-center"><StickyNote className="mx-auto h-12 w-12 text-slate-300" /><p className="mt-4 text-sm text-slate-500">{query ? "No matching notes." : "Your ideas, reminders and personal notes go here."}</p></div> : sections.map(section => section.notes.length > 0 && <section key={section.title} className="space-y-3" aria-label={section.title}>
      <h2 className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">{section.title}</h2>
      <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">{section.notes.map(note => <article key={note.id} data-color={note.color} className={`${styles.note} min-w-0 rounded-2xl border transition-shadow hover:shadow-md`}>
        <button type="button" disabled={busyIds.includes(note.id)} onClick={() => setEditor(note)} aria-label={`Edit note ${note.title || "Untitled note"}`} className="block w-full space-y-2 break-words p-4 pb-2 text-left disabled:opacity-50">
          {note.title && <h3 className="font-semibold">{note.title}</h3>}
          {note.content && <p className="line-clamp-8 whitespace-pre-wrap break-words text-sm leading-6">{note.content}</p>}
        </button>
        <div className="flex items-center justify-between gap-2 px-3 pb-3"><span className={`${styles.muted} pl-1 text-[10px]`}>{formatDate(note.updatedAt)}</span><div className="flex gap-1">
          <button type="button" disabled={busyIds.includes(note.id)} onClick={() => void change(note)} aria-label={note.isPinned ? "Unpin note" : "Pin note"} aria-pressed={note.isPinned} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/5 disabled:opacity-40">{note.isPinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}</button>
          <button type="button" disabled={busyIds.includes(note.id)} onClick={() => void change(note, true)} aria-label={`Delete note ${note.title || "Untitled note"}`} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/5 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button>
        </div></div>
      </article>)}</div>
    </section>)}
    {editor && <NoteEditor key={editor === "new" ? "new" : editor.id} note={editor === "new" ? undefined : editor} onClose={() => setEditor(null)} onSaved={note => {
      setNotes(current => sortNotes([...current.filter(row => row.id !== note.id), note])); setNotice("Note saved."); setError(""); setEditor(null);
    }} />}
  </div>;
}

function NoteEditor({ note, onClose, onSaved }: { note?: PersonalNoteRow; onClose: () => void; onSaved: (note: PersonalNoteRow) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [title, setTitle] = useState(note?.title || "");
  const [content, setContent] = useState(note?.content || "");
  const [color, setColor] = useState<PersonalNoteRow["color"]>(note?.color || "DEFAULT");
  const [isPinned, setPinned] = useState(note?.isPinned || false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  const dirty = title !== (note?.title || "") || content !== (note?.content || "") || color !== (note?.color || "DEFAULT") || isPinned !== (note?.isPinned || false);
  function close() { if (!busy && (!dirty || window.confirm("Discard unsaved changes to this note?"))) onClose(); }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (submitting.current) return;
    submitting.current = true; setBusy(true); setError("");
    try {
      const json = await fetch(note ? `/api/notes/${encodeURIComponent(note.id)}` : "/api/notes", {
        method: note ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, content, color, isPinned, ...(note ? { updatedAt: note.updatedAt } : {}) }),
      }).then(readResponse);
      onSaved(json.note);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save note."); }
    finally { submitting.current = false; setBusy(false); }
  }
  return <dialog ref={dialog} data-color={color} aria-labelledby="note-editor-title" onCancel={event => { event.preventDefault(); close(); }} className={`${styles.note} fixed inset-0 m-auto max-h-[90dvh] w-[min(94vw,38rem)] overflow-y-auto rounded-2xl border p-5 shadow-xl backdrop:bg-slate-900/50`}>
    <form onSubmit={save} className="space-y-4">
      <div className="flex items-center justify-between gap-2"><h2 id="note-editor-title" className="text-sm font-semibold">{note ? "Edit note" : "New note"}</h2><div className="flex gap-1"><button type="button" disabled={busy} aria-label="Pin note" aria-pressed={isPinned} onClick={() => setPinned(value => !value)} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/5"><Pin className={`h-4 w-4 ${isPinned ? "fill-current" : ""}`} /></button><button type="button" aria-label="Close note" disabled={busy} onClick={close} className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-black/5"><X className="h-4 w-4" /></button></div></div>
      <fieldset disabled={busy} className="space-y-3">
        <input autoFocus aria-label="Note title" placeholder="Title" maxLength={200} value={title} onChange={event => setTitle(event.target.value)} className="w-full border-0 bg-transparent text-lg font-semibold outline-none" />
        <textarea aria-label="Note content" placeholder="Take a note…" maxLength={20000} rows={10} value={content} onChange={event => setContent(event.target.value)} className="min-h-48 w-full resize-y border-0 bg-transparent text-sm leading-6 outline-none" />
        <div role="group" aria-label="Note color" className="flex flex-wrap gap-2">{NOTE_COLORS.map(value => <button type="button" key={value} data-color={value} aria-label={`${value.toLowerCase()} note color`} aria-pressed={color === value} onClick={() => setColor(value)} className={`${styles.note} ${styles.swatch} h-9 w-9 rounded-full border-2 ${color === value ? "ring-2 ring-indigo-500 ring-offset-2" : ""}`} />)}</div>
      </fieldset>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-current/10 pt-3"><p className={`${styles.muted} flex items-center gap-1 text-xs`}><LockKeyhole className="h-3 w-3" />Personal · Only you</p><button type="submit" disabled={busy || !(title.trim() || content.trim())} className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40">{busy ? "Saving…" : "Save note"}</button></div>
    </form>
  </dialog>;
}
