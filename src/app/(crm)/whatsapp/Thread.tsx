"use client";
import { AuthenticatedFileLink } from "@/components/AuthenticatedFile";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, CheckCheck, Clock3, FileText, Image as ImageIcon, MessageCircle, Send, TriangleAlert, UserRound } from "lucide-react";
import { api, badge, button, displayDate, displayTime, ErrorNotice, field, primary, RequestError, type Detail, type Message } from "./shared";

export type Draft = { type: "TEXT" | "IMAGE" | "DOCUMENT" | "TEMPLATE"; body: string; url: string; filename: string; templateId: string; requestId?: string; requestContent?: string };
export const emptyDraft: Draft = { type: "TEXT", body: "", url: "", filename: "", templateId: "" };
const quickReplies = ["Thanks for reaching out.", "I’ll check and get back to you.", "Could you share more details?"];
const statuses = { QUEUED: ["Queued", Clock3], SENT: ["Sent", Check], DELIVERED: ["Delivered", CheckCheck],
  READ: ["Read", CheckCheck], FAILED: ["Failed", TriangleAlert] } as const;

function Bubble({ message, name }: { message: Message; name: string }) {
  const outbound = message.direction === "OUTBOUND";
  const [status, Icon] = statuses[message.status as keyof typeof statuses] ?? statuses.QUEUED;
  return <article className={`grid w-fit min-w-0 max-w-[90%] gap-1 rounded-2xl px-3.5 py-2.5 sm:max-w-[82%] ${outbound
    ? "self-end rounded-br-sm border border-primary/20 bg-primary/10" : "self-start rounded-bl-sm border border-border bg-card"}`}>
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px]">
      <span className="font-semibold">{outbound ? message.sentBy?.name || "CRM staff" : name}</span>
      <time dateTime={message.occurredAt} title={displayDate(message.occurredAt)} className="text-muted-foreground">{displayTime(message.occurredAt)}</time>
    </div>
    {message.templateName && <span className="break-all text-xs text-muted-foreground">{message.templateName}</span>}
    {message.body && <p className="whitespace-pre-wrap break-words text-sm">{message.body}</p>}
    {message.mediaUrl && (message.mediaUrl.startsWith("/api/whatsapp/media/") || message.mediaUrl.startsWith("https://")) &&
      <AuthenticatedFileLink href={message.mediaUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 break-all text-sm font-medium underline underline-offset-2">
        {message.messageType === "IMAGE" ? <ImageIcon size={15} aria-hidden="true" /> : <FileText size={15} />}
        {message.mediaFilename || (message.messageType === "IMAGE" ? "Open image" : "Open document")}
      </AuthenticatedFileLink>}
    {outbound && <div className={`flex items-center gap-1 text-[11px] ${message.status === "READ" ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"}`}>
      <Icon size={13} aria-hidden="true" /><span>{status}</span>
    </div>}
    {message.errorMessage && <p className="break-words text-xs">{message.errorMessage}</p>}
  </article>;
}

export function Thread({ detail, draft, setDraft, clearDraft, sent, back, customer }: {
  detail: Detail; draft: Draft; setDraft: (draft: Draft) => void; clearDraft: (requestId: string) => void; sent: () => void; back: () => void; customer: () => void;
}) {
  const { conversation } = detail;
  const [older, setOlder] = useState<Message[]>([]);
  const [olderCursor, setOlderCursor] = useState<string | null | undefined>(undefined);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [clock, setClock] = useState(() => Date.now());
  const scroll = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const restoreHeight = useRef<number | null>(null);
  const cursor = olderCursor === undefined ? detail.olderCursor : olderCursor;
  const messages = [...new Map([...older, ...detail.messages].map(message => [message.id, message])).values()]
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id));
  const lastId = messages.at(-1)?.id;
  const windowOpen = detail.window.open && detail.window.closesAt !== null && clock < Date.parse(detail.window.closesAt);
  const type = windowOpen ? draft.type : "TEMPLATE";
  const activeTemplate = detail.templates.find(template => template.id === draft.templateId);
  const disabled = sending || conversation.optedOut || detail.connection.connectionState !== "CONNECTED";
  const name = conversation.senderName || `+${conversation.phone}`;
  const update = (change: Partial<Draft>) => setDraft({ ...draft, ...change, requestId: undefined, requestContent: undefined });

  useEffect(() => {
    if (!detail.window.open || !detail.window.closesAt) return;
    const remaining = Date.parse(detail.window.closesAt) - Date.now();
    const timer = setTimeout(() => setClock(Date.now()), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [detail.window.open, detail.window.closesAt]);
  useLayoutEffect(() => {
    const viewport = scroll.current;
    if (!viewport) return;
    if (restoreHeight.current !== null) {
      viewport.scrollTop += viewport.scrollHeight - restoreHeight.current;
      restoreHeight.current = null;
    } else if (pinned.current) viewport.scrollTop = viewport.scrollHeight;
  }, [lastId, older.length]);

  async function loadOlder() {
    if (!cursor || historyBusy) return;
    setHistoryBusy(true);
    setError("");
    try {
      const data = await api<Detail>(`/conversations/${conversation.id}?before=${encodeURIComponent(cursor)}`);
      restoreHeight.current = scroll.current?.scrollHeight ?? null;
      setOlder(previous => [...data.messages, ...previous]);
      setOlderCursor(data.olderCursor);
    } catch (failure) { setError((failure as Error).message); }
    finally { setHistoryBusy(false); }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || (type === "TEMPLATE" && !activeTemplate)) return;
    const content = type === "TEMPLATE" ? { templateName: activeTemplate?.name, templateLanguage: activeTemplate?.language }
      : type === "TEXT" ? { body: draft.body }
      : { body: draft.body, mediaUrl: draft.url, ...(type === "DOCUMENT" && draft.filename ? { mediaFilename: draft.filename } : {}) };
    const requestContent = JSON.stringify({ messageType: type, ...content });
    const requestId = (draft.requestContent === requestContent && draft.requestId) || crypto.randomUUID();
    setDraft({ ...draft, requestId, requestContent });
    setSending(true);
    setError("");
    try {
      const { message } = await api<{ message: Message }>(`/conversations/${conversation.id}/messages`, { data: {
        clientRequestId: requestId, messageType: type, ...content,
      } });
      clearDraft(requestId);
      pinned.current = true;
      if (message.errorMessage) setError(message.errorMessage);
      sent();
    } catch (failure) {
      setError((failure as Error).message);
      if (failure instanceof RequestError && [403, 409, 422].includes(failure.status)) sent();
    } finally { setSending(false); }
  }

  return <>
    <header className="flex flex-wrap items-center gap-2 border-b border-border p-3 sm:px-4">
      <button className={`${button} lg:hidden`} onClick={back} aria-label="Back to conversations"><ArrowLeft size={16} /></button>
      <div className="min-w-0 flex-1">
        <h2 className="truncate font-semibold">{name}</h2>
        <p className="truncate text-xs text-muted-foreground">+{conversation.phone} · Via {detail.connection.displayPhone}</p>
      </div>
      <span className={`${badge} ${windowOpen ? "bg-emerald-500/10" : "bg-amber-500/10"}`}
        title={detail.window.closesAt ? displayDate(detail.window.closesAt) : undefined}>{windowOpen ? "24h window open" : "24h window closed"}</span>
      <button className={`${button} xl:hidden`} onClick={customer} aria-label="Open customer panel"><UserRound size={16} /></button>
    </header>
    <div ref={scroll} onScroll={event => {
      const target = event.currentTarget;
      pinned.current = target.scrollHeight - target.scrollTop - target.clientHeight < 80;
    }} className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto bg-background/75 p-3 sm:p-4" aria-label="Message history">
      {cursor && <button className={`${button} self-center`} disabled={historyBusy} onClick={() => void loadOlder()}>Load older messages</button>}
      {messages.length ? messages.map((message, index) => {
        const day = new Date(message.occurredAt).toDateString();
        const previous = messages[index - 1];
        return <div key={message.id} className="flex flex-col gap-2.5">
          {(!previous || new Date(previous.occurredAt).toDateString() !== day) &&
            <span className="self-center rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(message.occurredAt))}
            </span>}
          <Bubble message={message} name={name} />
        </div>;
      }) : <div className="m-auto grid justify-items-center gap-2 p-4 text-center text-sm text-muted-foreground"><MessageCircle size={24} /> No messages yet.</div>}
    </div>
    <form onSubmit={send} className="grid shrink-0 gap-2 border-t border-border bg-card p-3 sm:px-4">
      <ErrorNotice message={error} />
      {conversation.optedOut ? <p className="text-sm">Customer opted out. Record a new opt-in before sending.</p>
        : detail.connection.connectionState !== "CONNECTED" ? <p className="text-sm">Reconnect this business number to send replies.</p>
        : <>
          <div className="flex flex-wrap items-center gap-2">
            {windowOpen ? <select aria-label="Message type" className={`${field} w-auto`} value={type} disabled={disabled}
              onChange={event => update({ type: event.target.value as Draft["type"] })}>
              <option value="TEXT">Text</option><option value="IMAGE">Image</option><option value="DOCUMENT">PDF / document</option><option value="TEMPLATE">Template</option>
            </select> : <p className="text-xs text-muted-foreground">Choose an approved template. Sending outside the 24-hour window requires recorded consent for its category.</p>}
            {type === "TEXT" && quickReplies.map(reply => <button key={reply} type="button" className={`${badge} hover:bg-muted`} disabled={disabled}
              onClick={() => update({ body: reply })}>{reply}</button>)}
          </div>
          {type === "TEMPLATE" ? <div className="grid gap-2">
            <select className={field} aria-label="Approved template" required value={draft.templateId} disabled={disabled || !detail.templates.length}
              onChange={event => update({ templateId: event.target.value })}>
              <option value="">{detail.templates.length ? "Choose approved template" : "No approved templates for this number"}</option>
              {detail.templates.map(template => <option key={template.id} value={template.id}>{template.name} · {template.language} · {template.category}</option>)}
            </select>
            {activeTemplate && <p className="max-h-20 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-2 text-xs">{activeTemplate.body}</p>}
          </div> : <>
            {type !== "TEXT" && <div className="grid gap-2 sm:grid-cols-2">
              <input className={field} type="url" required aria-label="Attachment HTTPS URL" placeholder="https://… attachment URL" value={draft.url}
                disabled={disabled} onChange={event => update({ url: event.target.value })} />
              {type === "DOCUMENT" && <input className={field} aria-label="Document filename" placeholder="Filename (optional)" value={draft.filename}
                maxLength={160} disabled={disabled} onChange={event => update({ filename: event.target.value })} />}
            </div>}
            <textarea className={`${field} max-h-24 resize-y`} rows={2} aria-label={type === "TEXT" ? "Reply" : "Attachment caption"}
              placeholder={type === "TEXT" ? "Write a reply…" : "Caption (optional)"} required={type === "TEXT"}
              maxLength={type === "TEXT" ? 4096 : 1024} value={draft.body} disabled={disabled}
              onChange={event => update({ body: event.target.value })} />
          </>}
          <button type="submit" className={`${primary} justify-self-end`}
            disabled={disabled || (type === "TEMPLATE" ? !activeTemplate : type === "TEXT" ? !draft.body.trim() : !draft.url.trim())}>
            <Send size={15} /> {sending ? "Sending…" : "Send"}
          </button>
        </>}
    </form>
  </>;
}
