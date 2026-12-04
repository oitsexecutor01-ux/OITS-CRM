"use client";
import { useEffect, useState } from "react";

type CompanyContact = { id: string; name: string; jobTitle?: string | null; isPrimary?: boolean; branch?: { name: string } | null };
export function CompanyContactSelect({ companyId, value, onChange, emptyLabel = "Select contact (optional)" }: {
  companyId?: string | null; value: string; onChange: (id: string) => void; emptyLabel?: string;
}) {
  const [contacts, setContacts] = useState<CompanyContact[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      setContacts([]); setError("");
      if (!companyId) { setLoading(false); return; }
      setLoading(true);
      try {
        const response = await fetch(`/api/contacts?${new URLSearchParams({ companyId })}`, { signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load company contacts.");
        if (!controller.signal.aborted) setContacts(data.contacts || []);
      } catch (error) { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Unable to load company contacts."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    });
    return () => controller.abort();
  }, [companyId]);
  return <div>
    <label className="block text-xs font-semibold text-slate-700">Contact person
      <select value={value} disabled={!companyId || loading} onChange={e => onChange(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal disabled:opacity-50">
        <option value="">{loading ? "Loading contacts…" : emptyLabel}</option>
        {contacts.map(contact => <option key={contact.id} value={contact.id}>{contact.name}{contact.jobTitle ? ` · ${contact.jobTitle}` : ""}{contact.branch ? ` · ${contact.branch.name}` : ""}{contact.isPrimary ? " · Primary" : ""}</option>)}
      </select>
    </label>
    {error && <p role="alert" className="mt-1 text-xs text-rose-600">{error}</p>}
    {!companyId && <p className="mt-1 text-xs text-slate-500">Choose a company to see its contacts.</p>}
  </div>;
}
