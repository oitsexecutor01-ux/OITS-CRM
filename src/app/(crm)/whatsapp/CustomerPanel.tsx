"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, UserRound } from "lucide-react";
import { api, badge, button, displayDate, ErrorNotice, field, primary, recordLabels, type Detail, type RecordType } from "./shared";

export function CustomerPanel({ detail, changed, back }: { detail: Detail; changed: () => void; back: () => void }) {
  const { conversation, staff, linkedRecord } = detail;
  const [form, setForm] = useState<"link" | "new" | "consent" | null>(null);
  const [type, setType] = useState<RecordType>("ENQUIRY");
  const [records, setRecords] = useState<{ id: string; label: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = `/conversations/${conversation.id}`;
  async function save(endpoint: string, data: unknown) {
    setBusy(true);
    setError("");
    try {
      await api(path + endpoint, { data });
      setForm(null);
      changed();
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  function submit(endpoint: string, values: Record<string, unknown> = {}) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void save(endpoint, { ...Object.fromEntries(new FormData(event.currentTarget)), ...values });
    };
  }
  function show(next: typeof form) {
    setError("");
    setRecords(null);
    setForm(form === next ? null : next);
  }

  return <div className="grid content-start gap-5 p-4">
    <div className="flex items-center gap-2">
      <button className={`${button} xl:hidden`} onClick={back} aria-label="Back to chat"><ArrowLeft size={16} /></button>
      <h2 className="font-semibold">Customer</h2>
    </div>
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground"><UserRound size={20} /></span>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{conversation.senderName || "WhatsApp customer"}</p>
        <p className="text-sm text-muted-foreground">+{conversation.phone}</p>
      </div>
    </div>
    <ErrorNotice message={error} />
    <label className="grid gap-1.5 text-sm font-medium">
      Assigned owner
      <select className={field} disabled={busy} value={conversation.ownerId ?? ""} onChange={event => void save("/assign", { ownerId: event.target.value || null })}>
        <option value="">Unassigned</option>
        {conversation.ownerId && !staff.some(user => user.id === conversation.ownerId) && <option value={conversation.ownerId}>Inactive staff member</option>}
        {staff.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
      </select>
    </label>
    <section className="grid gap-2 border-t border-border pt-4">
      <h3 className="text-sm font-semibold">CRM record</h3>
      {linkedRecord ? <Link href={linkedRecord.href} className="grid gap-1 rounded-lg border border-border bg-muted/50 p-3 hover:bg-muted">
        <span className="text-xs text-muted-foreground">{recordLabels[linkedRecord.type]}</span>
        <span className="break-words text-sm font-medium">{linkedRecord.label}</span>
      </Link> : <p className="text-sm text-muted-foreground">No accessible CRM record linked.</p>}
      <div className="flex flex-wrap gap-2">
        <button className={button} aria-expanded={form === "link"} onClick={() => show("link")}>Link existing</button>
        {detail.canCreateEnquiry && <button className={button} aria-expanded={form === "new"} onClick={() => show("new")}>New enquiry</button>}
      </div>
      {form === "link" && <div className="grid gap-2">
        <form className="grid gap-2" onSubmit={event => {
          event.preventDefault();
          const search = String(new FormData(event.currentTarget).get("search") || "");
          setBusy(true);
          setRecords(null);
          setError("");
          void api<{ records: { id: string; label: string }[] }>(`${path}/link?${new URLSearchParams({ type, search })}`)
            .then(result => setRecords(result.records)).catch((failure: Error) => setError(failure.message)).finally(() => setBusy(false));
        }}>
          <label className="grid gap-1 text-sm">Record type
            <select className={field} value={type} disabled={busy} onChange={event => { setType(event.target.value as RecordType); setRecords(null); }}>
              {Object.entries(recordLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm">Search records<input className={field} name="search" type="search" maxLength={120} /></label>
          <button type="submit" className={button} disabled={busy}>Find records</button>
        </form>
        {records?.length ? <form className="grid gap-2" onSubmit={submit("/link", { action: "LINK", type })}>
          <label className="grid gap-1 text-sm">Matching record
            <select className={field} name="recordId" required defaultValue="">
              <option value="" disabled>Select a record</option>
              {records.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
            </select>
          </label>
          <button type="submit" className={primary} disabled={busy}>Link record</button>
        </form> : records && <p className="text-sm text-muted-foreground">No matching records.</p>}
      </div>}
      {form === "new" && <form className="grid gap-2" onSubmit={submit("/link", { action: "CREATE_ENQUIRY" })}>
        <label className="grid gap-1 text-sm">New company<input className={field} name="companyName" required maxLength={160} /></label>
        <label className="grid gap-1 text-sm">Contact name<input className={field} name="contactName" required maxLength={120} defaultValue={conversation.senderName ?? ""} /></label>
        <label className="grid gap-1 text-sm">Enquiry title<input className={field} name="title" required maxLength={160} /></label>
        <label className="grid gap-1 text-sm">Service<input className={field} name="service" required maxLength={120} /></label>
        <label className="grid gap-1 text-sm">Requirement<textarea className={field} name="requirement" rows={3} required maxLength={4000} /></label>
        <button type="submit" className={primary} disabled={busy}>Create and link enquiry</button>
      </form>}
    </section>
    <section className="grid gap-2 border-t border-border pt-4">
      <div className="flex flex-wrap items-center gap-2"><h3 className="text-sm font-semibold">Messaging consent</h3>
        <span className={badge}>{conversation.optedOut ? "Opted out" : conversation.optInAt ? "Opt-in recorded" : "No recorded opt-in"}</span>
      </div>
      {conversation.optInAt && <p className="break-words text-xs text-muted-foreground">
        {conversation.optInScope} · {displayDate(conversation.optInAt)} · {conversation.optInSource}
      </p>}
      <div className="flex flex-wrap gap-2">
        <button className={button} aria-expanded={form === "consent"} onClick={() => show("consent")}>Record opt-in</button>
        {!conversation.optedOut && <button className={button} disabled={busy} onClick={() => void save("/opt-out", { optedOut: true })}>Record opt-out</button>}
      </div>
      {form === "consent" && <form className="grid gap-2" onSubmit={submit("/opt-out", { optedOut: false })}>
        <label className="grid gap-1 text-sm">Consent source<input className={field} required name="source" maxLength={300} placeholder="Website form or recorded request" /></label>
        <label className="grid gap-1 text-sm">Scope<select className={field} name="scope">
          <option value="UTILITY">Utility</option><option value="MARKETING">Marketing</option>
          <option value="AUTHENTICATION">Authentication</option><option value="ALL">All categories</option>
        </select></label>
        <button type="submit" className={primary} disabled={busy}>Save opt-in</button>
      </form>}
    </section>
  </div>;
}
