"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import { Modal } from "./Modal";
import type { ChatDirectory, ChatGroup } from "@/lib/chat-types";

export function DataShareToChat({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<ChatGroup[]>([]);
  const [channel, setChannel] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const pending = useRef<{ channel: string; messageId: string } | null>(null);

  async function show() {
    if (busy.current) return;
    busy.current = true;
    setOpen(true); setLoading(true); setError(""); setGroups([]); setChannel(""); pending.current = null;
    try {
      const response = await fetch("/api/chat", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load groups.");
      const directory = data as ChatDirectory;
      setGroups(directory.groups);
      if (directory.groups.length === 1) setChannel(directory.groups[0].id);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to load groups."); }
    finally { busy.current = false; setLoading(false); }
  }

  async function share(event: React.FormEvent) {
    event.preventDefault();
    if (busy.current || !channel) return;
    busy.current = true; setSending(true); setError("");
    if (pending.current?.channel !== channel) pending.current = { channel, messageId: crypto.randomUUID() };
    try {
      const response = await fetch(`/api/data/${encodeURIComponent(id)}/share-chat`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(pending.current),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to share Data.");
      setOpen(false);
      router.push(`/group-chat?${new URLSearchParams({ channel })}`);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to share Data."); }
    finally { busy.current = false; setSending(false); }
  }

  return <>
    <button type="button" onClick={() => void show()} disabled={loading || sending} aria-label={`Share ${name} to group chat`} className="inline-flex h-8 w-full items-center justify-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"><MessagesSquare className="h-3.5 w-3.5" />Share to Chat</button>
    <Modal open={open} onClose={() => { if (!loading && !sending) setOpen(false); }} title="Share to Chat" subtitle={name} maxWidth="md">
      <form onSubmit={share} className="space-y-4 whitespace-normal text-left">
        <p className="text-sm text-slate-600">Share the saved company, up to three contacts, service, quote, status and remark as a message visible to everyone in the selected group.</p>
        {loading ? <p role="status" className="text-sm text-slate-500">Loading your groups…</p> : groups.length ? <label className="block text-sm font-semibold text-slate-700">Group<select required value={channel} disabled={sending} onChange={event => setChannel(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"><option value="">Select a group</option>{groups.map(group => <option key={group.id} value={group.id}>{group.name} · {group.members.length} members</option>)}</select></label> : !error && <p className="text-sm text-slate-500">No department groups available. Ask your manager to check your department membership.</p>}
        {error && <p role="alert" className="text-sm text-rose-700">{error}{!groups.length && <button type="button" onClick={() => void show()} disabled={loading} className="ml-2 underline">Retry</button>}</p>}
        <div className="flex justify-end gap-2"><button type="button" disabled={loading || sending} onClick={() => setOpen(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Cancel</button><button type="submit" disabled={loading || sending || !channel} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{sending ? "Sharing…" : "Share to group"}</button></div>
      </form>
    </Modal>
  </>;
}
