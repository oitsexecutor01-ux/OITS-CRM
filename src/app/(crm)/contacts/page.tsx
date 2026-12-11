"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus, Search, Phone, Mail, MessageSquare, Users, Pencil, Trash2 } from "lucide-react";
import { Modal } from "@/components/Modal";
import { ContactShortcuts } from "@/components/ContactShortcuts";
import { useAuth } from "@/components/AppShell";
import { canEditWork } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";

interface ContactRow {
  id: string;
  companyId: string;
  name: string;
  jobTitle?: string | null;
  branch?: { id: string; name: string; city: string | null; address: string | null } | null;
  phone?: string | null;
  whatsappNumber?: string | null;
  email?: string | null;
  preferredChannel: "PHONE" | "WHATSAPP" | "EMAIL" | "MEETING";
  consentStatus: "OPTED_IN" | "PENDING" | "OPTED_OUT";
  isPrimary: boolean;
  lastCall?: { id: string; occurredAt: string; outcome: string | null; summary: string; staff: { id: string; name: string } } | null;
  company: { id: string; name: string; city?: string | null; assignedStaffId: string | null };
}

export default function ContactsPage() {
  const { user } = useAuth();
  const canWrite = user ? hasUserPermission(user, "contacts:write") : false;
  const canDelete = user ? hasUserPermission(user, "contacts:delete") : false;

  const [contacts, setContacts] = useState<ContactRow[]>([]);
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState("");
  const [consentFilter, setConsentFilter] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ContactRow | null>(null);
  const [companyId, setCompanyId] = useState("");
  const [name, setName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [branchName, setBranchName] = useState("");
  const [branchCity, setBranchCity] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [email, setEmail] = useState("");
  const [preferredChannel, setPreferredChannel] = useState<ContactRow["preferredChannel"]>("PHONE");
  const [consentStatus, setConsentStatus] = useState<ContactRow["consentStatus"]>("OPTED_IN");
  const [isPrimary, setIsPrimary] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const searchSequence = useRef(0);
  const loadContacts = useCallback(async () => {
    const sequence = ++searchSequence.current;
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (channelFilter) params.set("preferredChannel", channelFilter);
      if (consentFilter) params.set("consentStatus", consentFilter);
      const res = await fetch(`/api/contacts?${params.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (sequence !== searchSequence.current) return;
      if (!res.ok) throw new Error(json.error || "Failed to load contacts.");
      setContacts(json.contacts || []);
      setError(null);
    } catch (err) {
      if (sequence !== searchSequence.current) return;
      setError(err instanceof Error ? err.message : "Failed to load contacts.");
    } finally {
      if (sequence === searchSequence.current) setLoading(false);
    }
  }, [search, channelFilter, consentFilter]);
  useLiveRefresh(["contacts", "companies", "data", "imports", "sheets", "team"], () => loadContacts());


  useEffect(() => {
    let active = true;
    const sequence = searchSequence;
    void Promise.resolve().then(() => { if (active) return loadContacts(); });
    return () => { active = false; sequence.current++; };
  }, [loadContacts]);

  useEffect(() => {
    fetch("/api/companies")
      .then((r) => (r.ok ? r.json() : { companies: [] }))
      .then((d) => setCompanies(d.companies || []))
      .catch(() => {});
  }, []);

  const openCreate = () => {
    setEditing(null);
    setCompanyId(companies[0]?.id || "");
    setName("");
    setJobTitle("");
    setBranchName(""); setBranchCity(""); setBranchAddress("");
    setPhone("");
    setWhatsappNumber("");
    setEmail("");
    setPreferredChannel("PHONE");
    setConsentStatus("OPTED_IN");
    setIsPrimary(false);
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (c: ContactRow) => {
    setEditing(c);
    setCompanyId(c.companyId);
    setName(c.name);
    setJobTitle(c.jobTitle || "");
    setBranchName(c.branch?.name || ""); setBranchCity(c.branch?.city || ""); setBranchAddress(c.branch?.address || "");
    setPhone(c.phone || "");
    setWhatsappNumber(c.whatsappNumber || "");
    setEmail(c.email || "");
    setPreferredChannel(c.preferredChannel);
    setConsentStatus(c.consentStatus);
    setIsPrimary(c.isPrimary);
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const url = editing ? `/api/contacts/${editing.id}` : "/api/contacts";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          name,
          jobTitle: jobTitle || null,
          branchName: branchName || null,
          branchCity: editing || branchCity.trim() ? branchCity || null : undefined,
          branchAddress: editing || branchAddress.trim() ? branchAddress || null : undefined,
          phone: phone || null,
          whatsappNumber: whatsappNumber || null,
          email: email || null,
          preferredChannel,
          consentStatus,
          isPrimary,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Failed to save contact.");
        return;
      }
      setModalOpen(false);
      loadContacts();
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this contact?")) return;
    setError(null);
    try {
      const res = await fetch(`/api/contacts/${id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Failed to delete contact.");
        return;
      }
      void loadContacts();
    } catch {
      setError("Network error while deleting contact.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Contacts<PageHelp page="contacts" /></h1>
          <p className="text-sm text-slate-500">
            Directory of decision-makers across companies with channel preference and consent.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            disabled={companies.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
          >
            <Plus className="h-4 w-4" />
            Add Contact
          </button>
        )}
      </div>

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search contacts"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, company, email, phone..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Preferred Channels</option>
          <option value="PHONE">Phone</option>
          <option value="WHATSAPP">WhatsApp</option>
          <option value="EMAIL">Email</option>
          <option value="MEETING">Meeting</option>
        </select>
        <select
          value={consentFilter}
          onChange={(e) => setConsentFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Consent Statuses</option>
          <option value="OPTED_IN">Opted In</option>
          <option value="PENDING">Pending</option>
          <option value="OPTED_OUT">Opted Out</option>
        </select>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
          <button type="button" onClick={() => void loadContacts()} className="ml-3 font-semibold underline">
            Retry
          </button>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Contact</th>
                <th className="px-5 py-3.5">Company</th>
                <th className="px-5 py-3.5">Reachability</th>
                <th className="px-5 py-3.5">Channel & Consent</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-400">
                    Loading contacts...
                  </td>
                </tr>
              ) : contacts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-slate-500">
                    <Users className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    No contacts found.
                  </td>
                </tr>
              ) : (
                contacts.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2 font-semibold text-slate-900">
                        {c.name}
                        {c.isPrimary && (
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                            Primary
                          </span>
                        )}
                      </div>
                      {c.jobTitle && <div className="text-xs text-slate-500">{c.jobTitle}</div>}
                    </td>
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/companies/${c.company.id}`}
                        className="font-medium text-indigo-600 hover:underline"
                      >
                        {c.company.name}
                      </Link>
                      {c.branch && <div className="text-xs text-slate-600">{c.branch.name}{c.branch.city ? ` · ${c.branch.city}` : ""}{c.branch.address ? ` · ${c.branch.address}` : ""}</div>}
                      {c.company.city && (
                        <div className="text-xs text-slate-400">{c.company.city}</div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 space-y-1 text-xs text-slate-600">
                      {c.phone && (
                        <div className="flex items-center gap-1.5">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {c.phone}
                        </div>
                      )}
                      {c.whatsappNumber && (
                        <div className="flex items-center gap-1.5">
                          <MessageSquare className="h-3 w-3 text-emerald-500" />
                          {c.whatsappNumber}
                        </div>
                      )}
                      {c.email && (
                        <div className="flex items-center gap-1.5">
                          <Mail className="h-3 w-3 text-slate-400" />
                          {c.email}
                        </div>
                      )}
                      <div className="pt-1">
                        <ContactShortcuts
                          name={c.name}
                          phone={c.phone}
                          whatsappNumber={c.whatsappNumber}
                          email={c.email}
                          companyId={c.companyId}
                          contactId={c.id}
                          trackCallClick
                          currentUserId={user?.id}
                          callReadOnly={!user || !hasUserPermission(user, "activities:write") || !canEditWork(user, c.company.assignedStaffId)}
                          lastCall={c.lastCall}
                          onActionComplete={loadContacts}
                        />
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap gap-1.5">
                        <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {c.preferredChannel}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            c.consentStatus === "OPTED_IN"
                              ? "bg-emerald-50 text-emerald-700"
                              : c.consentStatus === "OPTED_OUT"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {c.consentStatus.replace("_", " ")}
                        </span>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        {canWrite && canEditWork(user, c.company.assignedStaffId) && (
                          <button
                            type="button"
                            onClick={() => openEdit(c)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDelete(c.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Contact" : "New Contact"}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Company *</label>
            <select
              value={companyId}
              onChange={(e) => setCompanyId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              required
            >
              <option value="">Select company</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Name *</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Job Title</label>
              <input
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <div className="space-y-3 rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-semibold text-slate-700">Branch (optional)</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-slate-600">Branch name
                <input value={branchName} onChange={e => setBranchName(e.target.value)} maxLength={160} placeholder="e.g. Chennai Main" className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
              </label>
              <label className="text-xs text-slate-600">Branch city
                <input value={branchCity} onChange={e => setBranchCity(e.target.value)} disabled={!branchName.trim()} maxLength={120} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:opacity-50" />
              </label>
            </div>
            <label className="block text-xs text-slate-600">Branch address
              <input value={branchAddress} onChange={e => setBranchAddress(e.target.value)} disabled={!branchName.trim()} maxLength={1000} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm disabled:opacity-50" />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">WhatsApp</label>
              <input
                type="text"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Preferred Channel
              </label>
              <select
                value={preferredChannel}
                onChange={(e) =>
                  setPreferredChannel(e.target.value as ContactRow["preferredChannel"])
                }
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="PHONE">Phone</option>
                <option value="WHATSAPP">WhatsApp</option>
                <option value="EMAIL">Email</option>
                <option value="MEETING">Meeting</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Consent Status
              </label>
              <select
                value={consentStatus}
                onChange={(e) => setConsentStatus(e.target.value as ContactRow["consentStatus"])}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="OPTED_IN">Opted In</option>
                <option value="PENDING">Pending</option>
                <option value="OPTED_OUT">Opted Out</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Primary contact
          </label>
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
              {submitting ? "Saving..." : "Save Contact"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
