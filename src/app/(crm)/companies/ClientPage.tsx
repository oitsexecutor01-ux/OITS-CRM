"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Building2,
  Plus,
  Search,
  Globe,
  MapPin,
  Pencil,
  Trash2,
  Users,
  BriefcaseBusiness,
  Tag,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { canEditWork, canManageAllWork } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";
import { LEAD_SOURCES } from "@/lib/utils";

interface StaffMember {
  id: string;
  name: string;
  role: string;
}

interface CompanyRow {
  id: string;
  name: string;
  industry?: string | null;
  city?: string | null;
  website?: string | null;
  source?: string | null;
  tags: string[];
  sheetOwnerId?: string | null;
  assignedStaffId?: string | null;
  assignedStaff?: { id: string; name: string } | null;
  client?: { id: string; clientCode: string; status: string } | null;
  _count: { contacts: number; enquiries: number; activities: number };
}

export default function CompaniesPage() {
  const { user } = useAuth();
  const canWrite = user ? hasUserPermission(user, "companies:write") : false;

  const [companies, setCompanies] = useState<CompanyRow[]>([]);
  const canDelete = user && hasUserPermission(user, "companies:delete");
  const eligible = (row: CompanyRow) => canDelete && canEditWork(user, row.assignedStaffId ?? row.sheetOwnerId);
  const targets = companies.filter(eligible);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [staffFilter, setStaffFilter] = useState("");
  const [clientFilter, setClientFilter] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CompanyRow | null>(null);
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [city, setCity] = useState("");
  const [website, setWebsite] = useState("");
  const [source, setSource] = useState("");
  const [assignedStaffId, setAssignedStaffId] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const searchSequence = useRef(0);
  const loadCompanies = useCallback(async () => {
    const sequence = ++searchSequence.current;
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (sourceFilter) params.set("source", sourceFilter);
      if (staffFilter) params.set("assignedStaffId", staffFilter);
      if (clientFilter) params.set("clientOnly", clientFilter);

      const res = await fetch(`/api/companies?${params.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (sequence !== searchSequence.current) return;
      if (!res.ok) throw new Error(json.error || "Failed to load companies.");
      setCompanies(json.companies);
      setError(null);
    } catch (err) {
      if (sequence !== searchSequence.current) return;
      setError(err instanceof Error ? err.message : "Failed to load companies.");
    } finally {
      if (sequence === searchSequence.current) setLoading(false);
    }
  }, [search, sourceFilter, staffFilter, clientFilter]);
  useLiveRefresh(["companies", "contacts", "data", "leads", "clients", "imports", "sheets", "team"], () => loadCompanies());


  useEffect(() => {
    let active = true;
    const sequence = searchSequence;
    void Promise.resolve().then(() => { if (active) return loadCompanies(); });
    return () => { active = false; sequence.current++; };
  }, [loadCompanies]);

  useEffect(() => {
    fetch("/api/users")
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((d) => setStaff(d.users || []))
      .catch(() => {});
  }, []);

  const openCreate = () => {
    setEditing(null);
    setName("");
    setIndustry("");
    setCity("");
    setWebsite("");
    setSource("Website");
    setAssignedStaffId(user?.id || "");
    setTagsInput("");
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (c: CompanyRow) => {
    setEditing(c);
    setName(c.name);
    setIndustry(c.industry || "");
    setCity(c.city || "");
    setWebsite(c.website || "");
    setSource(c.source || "");
    setAssignedStaffId(c.assignedStaffId || "");
    setTagsInput(c.tags.join(", "));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    const tags = tagsInput
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    try {
      const url = editing ? `/api/companies/${editing.id}` : "/api/companies";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          industry: industry || null,
          city: city || null,
          website: website || null,
          source: source || null,
          assignedStaffId: assignedStaffId || null,
          tags,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Failed to save company.");
        return;
      }
      setModalOpen(false);
      loadCompanies();
    } catch {
      setFormError("Network error while saving.");
    } finally {
      setSubmitting(false);
    }
  };

  async function removeCompanies(row?: CompanyRow) {
    const ids = row ? [row.id] : targets.map(company => company.id);
    if (deleting || !ids.length) return;
    const label = row ? row.name : `all ${ids.length} companies you can manage in these results`;
    const warning = `Permanently delete ${label}? Contacts and branches will also be deleted. Companies linked to Data, leads, clients or other work will be skipped.`;
    if (row ? !window.confirm(warning) : window.prompt(warning + "\nType DELETE to confirm.") !== "DELETE") return;
    setDeleting(true);
    setNotice("");
    try {
      const response = await fetch(row ? `/api/companies/${row.id}` : "/api/companies", {
        method: "DELETE",
        ...(row ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not delete companies.");
      const skipped = ids.length - result.count;
      setNotice(`Deleted ${result.count}.` + (skipped ? ` Skipped ${skipped} with linked records or changed access.` : ""));
      await loadCompanies();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not delete companies.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Companies<PageHelp page="companies" /></h1>
          <p className="text-sm text-slate-500">
            Manage prospect and client organizations with duplicate prevention.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canDelete && (
            <button type="button" disabled={loading || deleting || !targets.length || !!error}
              onClick={() => removeCompanies()}
              className="inline-flex items-center gap-2 rounded-xl border border-red-300 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50">
              <Trash2 className="h-4 w-4" /> Delete All
            </button>
          )}
          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition"
            >
              <Plus className="h-4 w-4" />
              Add Company
            </button>
          )}
        </div>

      </div>
      {notice && <p role="status" className="text-sm font-medium">{notice}</p>}
      {/* Filters */}
      <fieldset disabled={deleting} className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search companies"
            value={search}
            onChange={(e) => { setLoading(true); setSearch(e.target.value); }}
            placeholder="Search name, city, industry, tag..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={sourceFilter}
          onChange={(e) => { setLoading(true); setSourceFilter(e.target.value); }}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Sources</option>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select
          value={staffFilter}
          onChange={(e) => { setLoading(true); setStaffFilter(e.target.value); }}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Assigned Staff</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <select
          value={clientFilter}
          onChange={(e) => { setLoading(true); setClientFilter(e.target.value); }}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Accounts</option>
          <option value="true">Clients Only</option>
          <option value="false">Prospects Only</option>
        </select>
      </fieldset>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : companies.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-14 text-center">
          <Building2 className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">No companies found</p>
          <p className="mt-1 text-xs text-slate-500">
            Try adjusting your filters or create a new company.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {companies.map((company) => (
            <div
              key={company.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs hover:border-indigo-300 transition"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/companies/${company.id}`}
                    className="text-base font-bold text-slate-900 hover:text-indigo-600 transition"
                  >
                    {company.name}
                  </Link>
                  <div className="flex shrink-0">
                    {canWrite && canEditWork(user, company.assignedStaffId) && (
                      <button
                        type="button"
                        onClick={() => openEdit(company)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        aria-label={`Edit ${company.name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                    )}
                    {eligible(company) && (
                      <button type="button" disabled={deleting} aria-label={`Delete ${company.name}`}
                        onClick={() => removeCompanies(company)}
                        className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 disabled:opacity-50">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  {company.industry && <span>{company.industry}</span>}
                  {company.city && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      {company.city}
                    </span>
                  )}
                </div>

                {company.website && (
                  <a
                    href={
                      company.website.startsWith("http")
                        ? company.website
                        : `https://${company.website}`
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
                  >
                    <Globe className="h-3 w-3" />
                    {company.website}
                  </a>
                )}

                {company.tags.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {company.tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600"
                      >
                        <Tag className="h-2.5 w-2.5" />
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="mt-4 border-t border-slate-100 pt-3 flex items-center justify-between text-xs text-slate-500">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {company._count.contacts}
                  </span>
                  <span>{company._count.enquiries} enquiries</span>
                </div>
                {company.client ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <BriefcaseBusiness className="h-3 w-3" />
                    {company.client.clientCode}
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400">
                    {company.assignedStaff?.name || "Unassigned"}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Company" : "New Company"}
        subtitle="Company names are deduplicated automatically."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Company Name *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Industry</label>
              <input
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="e.g. Healthcare, SaaS"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. Bengaluru"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Website</label>
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="https://example.com"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Source</label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Select source</option>
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Assigned Staff
              </label>
              <select
                value={assignedStaffId}
                disabled={!canManageAllWork(user)}
                onChange={(e) => setAssignedStaffId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Unassigned</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tags (comma separated)
              </label>
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Enterprise, B2B, Priority"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Saving..." : editing ? "Save Changes" : "Create Company"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
