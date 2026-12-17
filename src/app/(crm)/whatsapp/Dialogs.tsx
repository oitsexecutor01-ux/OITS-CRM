"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, badge, button, displayDate, ErrorNotice, field, Modal, primary, type Connection, type Template } from "./shared";

export function NewChat({ connections, connectionError, loading, canStartLocalSandbox, setupConnection, close, opened }: {
  connections: Connection[]; connectionError: string; loading: boolean; canStartLocalSandbox: boolean;
  setupConnection?: () => void; close: () => void; opened: (id: string) => void;
}) {
  const connected = connections.filter(row => row.connectionState === "CONNECTED" && row.provider !== "TWILIO");
  const [selectedLine, setLine] = useState("");
  const line = connected.find(row => row.id === selectedLine) ?? connected[0];
  const localSandbox = !line && canStartLocalSandbox;
  const sandbox = localSandbox || line?.provider === "SANDBOX";
  const [simulationId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const result = await api<{ conversation: { id: string } }>("/conversations", { data: {
        ...(localSandbox ? { localSandbox: true } : { connectionId: line?.id }),
        phone: values.get("phone"), senderName: values.get("senderName"),
        inboundMessage: values.get("inboundMessage") || undefined, simulationId,
      } });
      opened(result.conversation.id);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <Modal title="New chat" close={close}>
    {loading ? <p role="status" className="text-sm">Loading business numbers…</p> : connectionError ? <ErrorNotice message={connectionError} /> :
      (line || localSandbox) ? <form className="grid gap-3" onSubmit={create}>
      {sandbox && <p className="text-sm text-muted-foreground">Sandbox uses simulated messages. Use a test phone number.</p>}
      {line && <label className="grid gap-1 text-sm">Business number
        <select className={field} value={line.id} onChange={event => setLine(event.target.value)}>
          {connected.map(row => <option key={row.id} value={row.id}>{row.displayPhone}{row.provider === "SANDBOX" ? " · Sandbox" : ""}</option>)}
        </select>
      </label>}
      <label className="grid gap-1 text-sm">Customer phone
        <input className={field} required name="phone" type="tel" maxLength={40} placeholder="+91 98765 43210" />
      </label>
      <label className="grid gap-1 text-sm">Customer name (optional)<input className={field} name="senderName" maxLength={120} /></label>
      {sandbox &&
        <label className="grid gap-1 text-sm">Simulate a customer message (optional)
          <textarea className={field} name="inboundMessage" rows={3} maxLength={4096} />
        </label>}
      <ErrorNotice message={error} />
      <button type="submit" className={primary} disabled={busy}>{busy ? "Opening…" : sandbox ? "Open test chat" : "Open chat"}</button>
    </form> : <div className="grid gap-3">
      <p className="text-sm">{setupConnection ? "Connect a WhatsApp business number or create a Sandbox connection." : "Ask a workspace admin to connect a WhatsApp business number or create a Sandbox connection."}</p>
      {setupConnection && <button type="button" className={primary} onClick={setupConnection}>Connect Business Number</button>}
    </div>}
  </Modal>;
}

export function ConnectionSettings({ close, changed, showFormFirst }: { close: () => void; changed: () => void; showFormFirst: boolean }) {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [provider, setProvider] = useState("META_CLOUD");
  const [templateLine, setTemplateLine] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function load(signal?: AbortSignal) {
    const [lines, registered] = await Promise.all([
      api<{ connections: Connection[] }>("/connections", { signal }),
      api<{ templates: Template[] }>("/templates", { signal }),
    ]);
    setConnections(lines.connections);
    setTemplates(registered.templates);
    setTemplateLine(current => lines.connections.some(line => line.connectionState === "CONNECTED" && line.id === current) ? current
      : lines.connections.find(line => line.connectionState === "CONNECTED")?.id ?? "");
  }
  useEffect(() => {
    const request = new AbortController();
    void Promise.resolve().then(() => load(request.signal)).catch((failure: Error) => { if (!request.signal.aborted) setError(failure.message); });
    return () => request.abort();
  }, []);

  async function action(work: () => Promise<string>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const message = await work();
      await load();
      changed();
      setNotice(message);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  const sandbox = connections.find(line => line.id === templateLine)?.provider === "SANDBOX";
  const connectionForm = <form aria-label="Connect Business Number" className={`grid gap-2.5 ${showFormFirst ? "" : "border-t border-border pt-4"}`} onSubmit={event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    void action(async () => {
      const result = await api<{ connection: Connection }>("/connections", { data: values });
      form.reset();
      return result.connection.lastError || "Connection saved.";
    });
  }}>
    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Connect Business Number</h3>
    <div className="grid gap-2 sm:grid-cols-2">
      <select aria-label="Provider" name="provider" className={field} value={provider} onChange={event => setProvider(event.target.value)}>
        <option value="META_CLOUD">Meta Cloud API</option><option value="SANDBOX">Sandbox</option>
      </select>
      <input aria-label="Display phone" placeholder="Display Phone (+91…)" name="displayPhone" className={field} type="tel" maxLength={40} required={provider === "SANDBOX"} />
      {provider === "META_CLOUD" && <>
        <input aria-label="WhatsApp business account ID" placeholder="WABA / Account ID" name="accountId" className={field} required inputMode="numeric" pattern="[0-9]+" />
        <input aria-label="Phone number ID" placeholder="Phone Number ID" name="phoneNumberId" className={field} required inputMode="numeric" pattern="[0-9]+" />
      </>}
    </div>
    <button type="submit" className={`${primary} justify-self-start`} disabled={busy}>Save Connection</button>
  </form>;
  return <Modal title="WhatsApp Connection Settings" close={close}>
    <div className="grid gap-5">
      <ErrorNotice message={error} />
      {notice && <p role="status" className="text-sm">{notice}</p>}
      {showFormFirst && connectionForm}
      <section className="grid gap-3" aria-label="Business numbers">
        {connections.map(line => <article key={line.id} className="grid gap-2 rounded-xl border border-border p-3 text-xs">
          <div>
            <p className="break-words font-semibold">{line.displayPhone} ({line.provider})</p>
            <p className="break-words text-muted-foreground">Account: {line.accountId} · State: {line.connectionState} · Health: {line.healthStatus}</p>
            {line.provider === "META_CLOUD" && <p className="text-muted-foreground">Last webhook {line.lastWebhookAt ? displayDate(line.lastWebhookAt) : "pending"}</p>}
          </div>
          <ErrorNotice message={line.lastError ?? ""} />
          <div className="flex flex-wrap gap-2">{(["check", "reconnect", "disconnect"] as const).filter(operation =>
            !(operation === "disconnect" && line.connectionState === "DISCONNECTED") && !(operation === "reconnect" && line.connectionState === "CONNECTED" && line.healthStatus === "HEALTHY")).map(operation =>
            <button type="button" key={operation} className={operation === "reconnect" ? primary : operation === "disconnect"
              ? "rounded-lg bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-500/20 disabled:opacity-50 dark:text-rose-300" : button}
              disabled={busy}
              onClick={() => void action(async () => {
                const result = await api<{ connection: Connection }>(`/connections/${line.id}`, { method: "PATCH", data: { action: operation } });
                return result.connection.lastError || `${result.connection.displayPhone} · ${result.connection.connectionState}`;
              })}>{operation === "check" ? "Check" : operation === "reconnect" ? "Reconnect" : "Disconnect"}</button>)}</div>
        </article>)}
        {!connections.length && <p className="text-sm text-muted-foreground">No business numbers configured.</p>}
      </section>
      {!showFormFirst && connectionForm}
      {(templateLine || templates.length > 0) && <details className="border-t border-border pt-3">
        <summary className="cursor-pointer text-xs font-semibold text-muted-foreground">Message templates</summary>
        {templateLine && <form className="mt-3 grid gap-3" onSubmit={event => {
          event.preventDefault();
          const form = event.currentTarget;
          const values = Object.fromEntries(new FormData(form));
          void action(async () => {
            const result = await api<{ template: Template }>("/templates", { data: values });
            return `Template ${result.template.name} · ${result.template.approvalState}`;
          });
        }}>
          <h3 className="font-semibold">Register or refresh a template</h3>
          <label className="grid gap-1 text-sm">Business number
            <select className={field} name="connectionId" value={templateLine} onChange={event => setTemplateLine(event.target.value)}>
              {connections.filter(line => line.connectionState === "CONNECTED").map(line => <option key={line.id} value={line.id}>{line.displayPhone}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-sm">Template name<input className={field} name="name" required placeholder="hello_world" /></label>
            <label className="grid gap-1 text-sm">Language<input className={field} name="language" required placeholder="en_US" /></label>
          </div>
          {sandbox && <>
            <label className="grid gap-1 text-sm">Body<textarea className={field} name="body" required rows={2} /></label>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-sm">Category<select name="category" className={field}><option>UTILITY</option><option>MARKETING</option><option>AUTHENTICATION</option></select></label>
              <label className="grid gap-1 text-sm">Approval state<select name="approvalState" className={field}><option>PENDING</option><option>APPROVED</option><option>REJECTED</option></select></label>
            </div>
          </>}
          <button type="submit" className={primary} disabled={busy}>{sandbox ? "Save Sandbox template" : "Sync from Meta"}</button>
        </form>}
        {!!templates.length && <ul className="mt-3 grid gap-2 text-sm">
          {templates.map(template => <li key={template.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2">
            <span className="font-medium break-all">{template.name}</span><span>{template.language}</span>
            <span className={badge}>{template.approvalState}</span>{!template.isSendable && <span className={badge}>Unsupported components</span>}
          </li>)}
        </ul>}
      </details>}
    </div>
  </Modal>;
}
