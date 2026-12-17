"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export type RecordType = "DATA_RECORD" | "ENQUIRY" | "CLIENT" | "COMPANY" | "CONTACT";
export const recordLabels: Record<RecordType, string> = {
  DATA_RECORD: "Data record", ENQUIRY: "Enquiry", CLIENT: "Client", COMPANY: "Company", CONTACT: "Contact",
};
export type Connection = {
  id: string; displayPhone: string; provider: "META_CLOUD" | "SANDBOX" | "TWILIO"; connectionState: string;
  accountId?: string; phoneNumberId?: string; healthStatus?: string; lastError?: string; lastWebhookAt?: string;
};
export type Template = { id: string; connectionId: string; name: string; language: string; category: string; body: string; approvalState: string; isSendable: boolean };
export type Message = {
  id: string; conversationId: string; direction: "INBOUND" | "OUTBOUND"; messageType: "TEXT" | "IMAGE" | "DOCUMENT" | "TEMPLATE";
  body: string; templateName: string | null; mediaUrl: string | null; mediaFilename: string | null; status: string;
  errorMessage: string | null; occurredAt: string; sentBy: { name: string } | null;
};
export type Detail = {
  conversation: { id: string; phone: string; senderName: string | null; ownerId: string | null; connectionId: string;
    optedOut: boolean; optInAt: string | null; optInSource: string | null; optInScope: string | null };
  messages: Message[]; staff: { id: string; name: string }[];
  linkedRecord: { id: string; type: RecordType; label: string; href: string } | null;
  connection: Pick<Connection, "provider" | "displayPhone" | "connectionState">; templates: Template[];
  window: { open: boolean; closesAt: string | null }; readThroughId?: string; olderCursor: string | null;
  canCreateEnquiry: boolean;
};
export type ConversationList = {
  conversations: { id: string; senderName: string | null; phone: string; lastMessageAt: string; lastMessagePreview: string | null;
    ownerName: string | null; optedOut: boolean; linkedRecordType: RecordType | null; unread: number }[];
  nextCursor: string | null; connections: Connection[];
};
export const root = "/api/whatsapp";
export const button = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50";
export const primary = "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-xl bg-[#2c8059] px-3.5 py-1 text-xs font-semibold text-white hover:bg-[#256c4c] disabled:opacity-50";
export const field = "w-full min-w-0 rounded-xl border border-border bg-card px-3 py-2 text-sm focus-visible:outline-2 focus-visible:outline-[#2c8059]";
export const badge = "inline-flex rounded-full border border-border px-2 py-0.5 text-[11px] font-medium";
export const displayDate = (date: string) => new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short" }).format(new Date(date));
export const displayTime = (date: string) => new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(new Date(date));

export class RequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function api<T>(path: string, options: { data?: unknown; method?: "POST" | "PATCH"; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetch(root + path, {
    cache: "no-store", signal: options.signal, method: options.method ?? (options.data ? "POST" : "GET"),
    ...(options.data ? { body: JSON.stringify(options.data), headers: { "Content-Type": "application/json" } } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new RequestError(result?.error ?? "The inbox request failed. Try again.", response.status);
  return result;
}

export function ErrorNotice({ message }: { message: string }) {
  return message ? <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-2 text-sm">{message}</p> : null;
}

export function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); close(); }}
    className="fixed inset-0 m-auto max-h-[85dvh] w-[min(94vw,36rem)] overflow-auto rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-xl backdrop:bg-black/35 sm:p-6">
    <header className="mb-4 flex items-center justify-between gap-3">
      <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
      <button type="button" className="grid size-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" onClick={close} aria-label="Close"><X size={18} /></button>
    </header>
    {children}
  </dialog>;
}
