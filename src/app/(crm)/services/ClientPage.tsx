"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";
import { PageHelp } from "@/components/PageHelp";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plus, Save, Layers } from "lucide-react";
import { useAuth } from "@/components/AppShell";
import { canManageServiceCatalog, catalogCategoriesSchema, type ServiceCategory } from "@/lib/service-catalog";

const input = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-60";
export default function ServicesPage() {
  const { user, loading: authLoading } = useAuth();
  const allowed = canManageServiceCatalog(user);
  const [categories, setCategories] = useState<ServiceCategory[]>([]);
  const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState("");
  const editRevision = useRef(0);
  const load = useCallback(async (background = false) => {
    const revision = editRevision.current;
    if (!background) { setLoading(true); setError(""); }
    try {
      const res = await fetch("/api/service-catalog", { cache: "no-store" }); const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load catalogue");
      if (background && revision !== editRevision.current) return;
      setCategories(json.categories); setVersion(json.version); setDirty(false);
    } catch (err) { if (!background) setError(err instanceof Error ? err.message : "Unable to load catalogue"); }
    finally { if (!background) setLoading(false); }
  }, []);
  useLiveRefresh(["services"], () => load(true), allowed && !dirty && !saving && !loading);

  useEffect(() => { if (allowed) void Promise.resolve().then(() => load()); }, [allowed, load]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const edit = (fn: (current: ServiceCategory[]) => ServiceCategory[]) => { editRevision.current++; setCategories(fn); setDirty(true); setNotice(""); };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (saving) return;
    const parsed = catalogCategoriesSchema.safeParse(categories);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    editRevision.current++; setSaving(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/service-catalog", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ version, categories: parsed.data }) });
      const json = await res.json().catch(() => ({})); if (!res.ok) throw new Error(json.error || "Unable to save catalogue");
      setCategories(json.categories); setVersion(json.version); setDirty(false); setNotice("Categories and services saved. They are now available in the forms.");
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to save catalogue"); }
    finally { setSaving(false); }
  };
  if (authLoading) return <p className="text-sm text-slate-500">Loading account…</p>;
  if (!allowed) return <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">Only Founder, CEO, Director, GM and HR can manage categories and services.</p>;
  return <form onSubmit={save} className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><Layers />Categories &amp; Services<PageHelp page="services" /></h1><p className="mt-1 text-sm text-slate-500">Manage the shared service options used by every team. Hide old options to keep existing records intact.</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={loading || saving || !version} onClick={() => { if (!dirty || confirm("Discard your unsaved changes and reload?")) void load(); }} className="rounded-xl border bg-white px-4 py-2 text-sm disabled:opacity-50">Reload</button><button disabled={loading || saving || !version || !dirty} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Save size={16} />{saving ? "Saving…" : "Save changes"}</button></div></div>
    {error && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}{!version && <button type="button" onClick={() => void load()} className="ml-2 underline">Retry</button>}</div>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {loading ? <p>Loading catalogue…</p> : <>
      <input aria-label="Search categories and services" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search categories and services…" className={input} />
      <fieldset disabled={saving || !version} className="space-y-4">
      {categories.filter(category => `${category.name} ${category.services.map(item => item.name).join(" ")}`.toLowerCase().includes(search.toLowerCase())).map(category => <section key={category.id} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3"><label className="min-w-48 flex-1 text-xs font-semibold text-slate-600">Category name<input aria-label="Category name" value={category.name} maxLength={120} required onChange={e => edit(list => list.map(row => row.id === category.id ? { ...row, name: e.target.value } : row))} className={`${input} mt-1`} /></label><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={category.active} onChange={e => edit(list => list.map(row => row.id === category.id ? { ...row, active: e.target.checked } : row))} />Visible in forms</label></div>
        <div className="grid gap-2 sm:grid-cols-2">{category.services.map(item => <div key={item.id} className="flex items-center gap-2 rounded-lg bg-slate-50 p-2"><input aria-label={`Service in ${category.name}`} value={item.name} maxLength={120} required onChange={e => edit(list => list.map(row => row.id === category.id ? { ...row, services: row.services.map(service => service.id === item.id ? { ...service, name: e.target.value } : service) } : row))} className={input} /><label className="flex shrink-0 items-center gap-1 text-xs text-slate-600"><input type="checkbox" checked={item.active} onChange={e => edit(list => list.map(row => row.id === category.id ? { ...row, services: row.services.map(service => service.id === item.id ? { ...service, active: e.target.checked } : service) } : row))} />Visible</label></div>)}</div>
        <button type="button" disabled={category.services.length >= 100} onClick={() => edit(list => list.map(row => row.id === category.id ? { ...row, services: [...row.services, { id: crypto.randomUUID(), name: "", active: true }] } : row))} className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-700 disabled:opacity-50"><Plus size={16} />Add service</button>
      </section>)}
      <button type="button" disabled={categories.length >= 50} onClick={() => { setSearch(""); edit(list => [...list, { id: crypto.randomUUID(), name: "", active: true, services: [] }]); }} className="inline-flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 disabled:opacity-50"><Plus size={16} />Add category</button>
      </fieldset>
      {dirty && <p className="text-xs text-amber-700">Unsaved changes — select Save changes to publish these options to the forms.</p>}
    </>}
  </form>;
}
