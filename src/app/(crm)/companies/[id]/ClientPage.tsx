"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Globe,
  MapPin,
  Plus,
  Phone,
  Mail,
  MessageSquare,
  Pencil,
  Trash2,
  BriefcaseBusiness,
  Kanban,
} from "lucide-react";
import { CompanyLocationCard } from "@/components/CompanyLocationCard";
import type { LocationCompany } from "@/lib/location";
import { Modal } from "@/components/Modal";
import { ActivityTimeline, type ActivityItem } from "@/components/ActivityTimeline";
import { ContactShortcuts } from "@/components/ContactShortcuts";
import { useAuth } from "@/components/AppShell";
import { canEditWork } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";
import { ENQUIRY_STAGES, formatCurrency } from "@/lib/utils";

interface ContactItem {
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
}

interface CompanyDetail extends LocationCompany {
  directoryRemovedAt?: string | null;
  sheetOwnerId?: string | null;
  id: string;
  name: string;
  industry?: string | null;
  city?: string | null;
  website?: string | null;
  source?: string | null;
  tags: string[];
  assignedStaff?: { id: string; name: string; email: string } | null;
  client?: { id: string; clientCode: string; status: string } | null;
  contacts: ContactItem[];
  enquiries: Array<{
    id: string;
    title: string;
    service: string;
    stage: string;
    quotedAmount?: string | number | null;
    currency: string;
    owner?: { name: string } | null;
  }>;
  activities: ActivityItem[];
}

export default function CompanyDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const canDeleteContact = user ? hasUserPermission(user, "contacts:delete") : false;
  const canDeleteCompany = user ? hasUserPermission(user, "companies:delete") : false;

  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const canWriteContact = !!user && hasUserPermission(user, "contacts:write") && canEditWork(user, company?.assignedStaff?.id);
  const canWriteActivity = !!user && hasUserPermission(user, "activities:write") && canEditWork(user, company?.assignedStaff?.id);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [contactModal, setContactModal] = useState(false);
  const [editingContact, setEditingContact] = useState<ContactItem | null>(null);
  const [cName, setCName] = useState("");
  const [cTitle, setCTitle] = useState("");
  const [branchName, setBranchName] = useState("");
  const [branchCity, setBranchCity] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [cWhatsapp, setCWhatsapp] = useState("");
  const [cEmail, setCEmail] = useState("");
  const [cChannel, setCChannel] = useState<ContactItem["preferredChannel"]>("PHONE");
  const [cConsent, setCConsent] = useState<ContactItem["consentStatus"]>("PENDING");
  const [cPrimary, setCPrimary] = useState(false);
  const [cSubmitting, setCSubmitting] = useState(false);
  const [cError, setCError] = useState<string | null>(null);

  const loadCompany = useCallback(async (background = false) => {
    try {
      const res = await fetch(`/api/companies/${params.id}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Company not found.");
      setCompany(json.company);
      setError(null);
    } catch (err) {
      if (!background) setError(err instanceof Error ? err.message : "Failed to load company.");
    } finally {
      setLoading(false);
    }
  }, [params.id]);
  useLiveRefresh(["companies", "contacts", "activities", "follow-ups", "team"], () => loadCompany(true), !loading);


  useEffect(() => {
    void Promise.resolve().then(() => loadCompany());
  }, [loadCompany]);

  const openContactModal = (contact?: ContactItem) => {
    if (contact) {
      setEditingContact(contact);
      setCName(contact.name);
      setCTitle(contact.jobTitle || "");
    setBranchName(contact.branch?.name || ""); setBranchCity(contact.branch?.city || ""); setBranchAddress(contact.branch?.address || "");
      setCPhone(contact.phone || "");
      setCWhatsapp(contact.whatsappNumber || "");
      setCEmail(contact.email || "");
      setCChannel(contact.preferredChannel);
      setCConsent(contact.consentStatus);
      setCPrimary(contact.isPrimary);
    } else {
      setEditingContact(null);
      setCName("");
      setCTitle("");
    setBranchName(""); setBranchCity(""); setBranchAddress("");
      setCPhone("");
      setCWhatsapp("");
      setCEmail("");
      setCChannel("PHONE");
      setCConsent("OPTED_IN");
      setCPrimary((company?.contacts.length || 0) === 0);
    }
    setCError(null);
    setContactModal(true);
  };

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!company) return;
    setCSubmitting(true);
    setCError(null);
    try {
      const url = editingContact
        ? `/api/contacts/${editingContact.id}`
        : "/api/contacts";
      const method = editingContact ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId: company.id,
          name: cName,
          jobTitle: cTitle || null,
          branchName: branchName || null,
          branchCity: editingContact || branchCity.trim() ? branchCity || null : undefined,
          branchAddress: editingContact || branchAddress.trim() ? branchAddress || null : undefined,
          phone: cPhone || null,
          whatsappNumber: cWhatsapp || null,
          email: cEmail || null,
          preferredChannel: cChannel,
          consentStatus: cConsent,
          isPrimary: cPrimary,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setCError(json.error || "Failed to save contact.");
        return;
      }
      setContactModal(false);
      loadCompany();
    } catch {
      setCError("Network error.");
    } finally {
      setCSubmitting(false);
    }
  };

  const handleDeleteContact = async (contactId: string) => {
    if (!confirm("Delete this contact?")) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/contacts/${contactId}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Failed to delete contact.");
        return;
      }
      void loadCompany();
    } catch {
      setActionError("Network error while deleting contact.");
    }
  };

  const handleDeleteCompany = async () => {
    if (!company || !confirm(`Remove "${company.name}" from Companies? All linked records will be kept.`)) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/companies/${company.id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(json.error || "Failed to delete company.");
        return;
      }
      router.push("/companies");
    } catch {
      setActionError("Network error while deleting company.");
    }
  };

  if (loading) {
    return <div className="h-64 animate-pulse rounded-2xl bg-white border border-slate-200" />;
  }

  if (error || !company) {
    return (
      <div className="space-y-4">
        <Link
          href="/companies"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Companies
        </Link>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error || "Company not found."}
        </div>
      </div>
    );
  }

  const visibleContacts = company.contacts.filter(contact => matchesSearch(search, contact.name, contact.jobTitle, contact.email, contact.phone, contact.whatsappNumber));
  const visibleEnquiries = company.enquiries.filter(enquiry => matchesSearch(search, enquiry.title, enquiry.service, enquiry.stage));
  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <Link
            href="/companies"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Companies
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">{company.name}<PageHelp page="company-detail" /></h1>
            {company.client && (
              <Link
                href={`/clients/${company.client.id}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 border border-emerald-200"
              >
                <BriefcaseBusiness className="h-3.5 w-3.5" />
                Client {company.client.clientCode}
              </Link>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            {company.industry && <span>{company.industry}</span>}
            {company.city && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {company.city}
              </span>
            )}
            {company.website && (
              <a
                href={
                  company.website.startsWith("http")
                    ? company.website
                    : `https://${company.website}`
                }
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
              >
                <Globe className="h-3.5 w-3.5" />
                {company.website}
              </a>
            )}
            {company.source && <span>Source: {company.source}</span>}
            {company.assignedStaff && <span>Owner: {company.assignedStaff.name}</span>}
          </div>
        </div>

        {canDeleteCompany && !company.directoryRemovedAt && canEditWork(user, company.assignedStaff?.id ?? company.sheetOwnerId) && (
          <button
            type="button"
            onClick={handleDeleteCompany}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Company
          </button>
        )}
      </div>

      {actionError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {actionError}
        </div>
      )}

      <CompanyLocationCard company={company} onSaved={loadCompany} />

      <SearchBox value={search} onChange={setSearch} label="Search this company" placeholder="Search this company’s contacts, phones, emails or enquiries…" />

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-2">
          {/* Contacts */}

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Contacts ({visibleContacts.length})
              </h2>
              {canWriteContact && (
                <button
                  type="button"
                  onClick={() => openContactModal()}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Contact
                </button>
              )}
            </div>

            {visibleContacts.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">{search ? "No contacts match your search." : "No contacts added yet."}</p>
            ) : (
              <div className="mt-4 space-y-3">
                {visibleContacts.map((contact) => (
                  <div
                    key={contact.id}
                    id={`contact-${contact.id}`}
                    className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900">
                            {contact.name}
                          </span>
                          {contact.isPrimary && (
                            <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                              Primary
                            </span>
                          )}
                        </div>
                        {contact.jobTitle && (
                          <div className="text-xs text-slate-500">{contact.jobTitle}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {canWriteContact && (
                          <button
                            type="button"
                            onClick={() => openContactModal(contact)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {canDeleteContact && (
                          <button
                            type="button"
                            onClick={() => handleDeleteContact(contact.id)}
                            className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-2 space-y-1 text-xs text-slate-600">
                      {contact.branch && <div className="rounded-lg bg-accent p-2 text-accent-foreground">{contact.branch.name}{contact.branch.city ? ` · ${contact.branch.city}` : ""}{contact.branch.address ? ` · ${contact.branch.address}` : ""}</div>}
                      {contact.phone && (
                        <div className="flex items-center gap-1.5">
                          <Phone className="h-3 w-3 text-slate-400" />
                          {contact.phone}
                        </div>
                      )}
                      {contact.whatsappNumber && (
                        <div className="flex items-center gap-1.5">
                          <MessageSquare className="h-3 w-3 text-emerald-500" />
                          WhatsApp: {contact.whatsappNumber}
                        </div>
                      )}
                      {contact.email && (
                        <div className="flex items-center gap-1.5">
                          <Mail className="h-3 w-3 text-slate-400" />
                          {contact.email}
                        </div>
                      )}
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                          Prefers: {contact.preferredChannel}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            contact.consentStatus === "OPTED_IN"
                              ? "bg-emerald-50 text-emerald-700"
                              : contact.consentStatus === "OPTED_OUT"
                              ? "bg-rose-50 text-rose-700"
                              : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          Consent: {contact.consentStatus.replace("_", " ")}
                        </span>
                      </div>
                      <ContactShortcuts
                        name={contact.name}
                        phone={contact.phone}
                        whatsappNumber={contact.whatsappNumber}
                        email={contact.email}
                        companyId={company.id}
                        contactId={contact.id}
                        onActionComplete={loadCompany}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Enquiries */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Enquiries ({visibleEnquiries.length})
              </h2>
              <Link
                href="/enquiries"
                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
              >
                <Kanban className="h-3.5 w-3.5" />
                Pipeline
              </Link>
            </div>
            {visibleEnquiries.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">{search ? "No enquiries match your search." : "No enquiries for this company."}</p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {visibleEnquiries.map((enq) => {
                  const stageMeta = ENQUIRY_STAGES.find((s) => s.key === enq.stage);
                  return (
                    <Link
                      key={enq.id}
                      href={`/enquiries/${enq.id}`}
                      className="block rounded-xl border border-slate-200 p-3 hover:border-indigo-300 transition"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900">{enq.title}</span>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                            stageMeta?.color || ""
                          }`}
                        >
                          {stageMeta?.label || enq.stage}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-500">
                        <span>{enq.service}</span>
                        <span className="font-semibold text-slate-700">
                          {formatCurrency(enq.quotedAmount, enq.currency)}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Activity Timeline */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-3">
          <h2 className="mb-4 text-base font-semibold text-slate-900">Activity Timeline</h2>
          <ActivityTimeline
            activities={company.activities}
            companyId={company.id}
            contacts={company.contacts.map((c) => ({ id: c.id, name: c.name }))}
            onActivityAdded={loadCompany}
            canWrite={canWriteActivity}
          />
        </div>
      </div>

      <Modal
        open={contactModal}
        onClose={() => setContactModal(false)}
        title={editingContact ? "Edit Contact" : "Add Contact"}
        subtitle={`Contact for ${company.name}`}
      >
        <form onSubmit={handleSaveContact} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Name *</label>
              <input
                type="text"
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Job Title</label>
              <input
                type="text"
                value={cTitle}
                onChange={(e) => setCTitle(e.target.value)}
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
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                WhatsApp Number
              </label>
              <input
                type="text"
                value={cWhatsapp}
                onChange={(e) => setCWhatsapp(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
            <input
              type="email"
              value={cEmail}
              onChange={(e) => setCEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Preferred Channel
              </label>
              <select
                value={cChannel}
                onChange={(e) => setCChannel(e.target.value as ContactItem["preferredChannel"])}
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
                value={cConsent}
                onChange={(e) => setCConsent(e.target.value as ContactItem["consentStatus"])}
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
              checked={cPrimary}
              onChange={(e) => setCPrimary(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            Mark as primary contact for this company
          </label>

          {cError && <p className="text-xs font-medium text-rose-600">{cError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setContactModal(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={cSubmitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {cSubmitting ? "Saving..." : "Save Contact"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
