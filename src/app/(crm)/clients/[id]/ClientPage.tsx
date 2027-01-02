"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { RecordDataStatus } from "@/components/RecordDataStatus";
import { PageHelp } from "@/components/PageHelp";
import { SearchBox } from "@/components/SearchBox";
import { matchesSearch } from "@/lib/search";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  Calendar,
  Phone,
  Mail,
  FileText,
  ClipboardCheck,
  Award,
} from "lucide-react";
import { ContactDirectLinks } from "@/components/ContactDirectLinks";
import { ActivityTimeline, type ActivityItem } from "@/components/ActivityTimeline";
import { LocationFields, LocationMap, emptyLocation, locationDraft } from "@/components/ClientLocation";
import { canEditWork } from "@/lib/work-permissions";
import { locationSchema, type LocationCompany } from "@/lib/location";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { hasUserPermission } from "@/lib/rbac";
import { formatCurrency, formatDate } from "@/lib/utils";

interface ClientDetail {
  id: string;
  clientCode: string;
  service: string;
  requirement?: string | null;
  quotedAmount?: string | number | null;
  currency: string;
  acceptedQuoteRef?: string | null;
  agreedScope?: string | null;
  kickoffDate?: string | null;
  targetDeliveryDate?: string | null;
  preservedNotes?: string | null;
  status: string;
  convertedAt: string;
  convertedBy?: { id: string; name: string } | null;
  company: LocationCompany & {
    assignedStaffId?: string | null;
    id: string;
    name: string;
    industry?: string | null;
    city?: string | null;
    website?: string | null;
    contacts: Array<{
      id: string;
      name: string;
      jobTitle?: string | null;
      branch?: { name: string; city: string | null; address: string | null } | null;
      phone?: string | null;
      whatsappNumber?: string | null;
      email?: string | null;
      isPrimary: boolean;
    }>;
    enquiries: Array<{
      id: string;
      title: string;
      service: string;
      stage: string;
      quotedAmount?: string | number | null;
      currency: string;
      quotations: Array<{
        id: string;
        quoteRef: string;
        status: string;
      }>;
    }>;
  };
  sourceEnquiry?: { id: string; title: string } | null;
  handoffs: Array<{
    id: string;
    status: string;
    agreedScope: string;
    acceptedQuoteRef?: string | null;
    kickoffDate?: string | null;
    targetDeliveryDate?: string | null;
    handoffNotes?: string | null;
    deliveryOwner?: { id: string; name: string } | null;
  }>;
  activities: ActivityItem[];
}

export default function ClientDetailPage() {
  const params = useParams<{ id: string }>();
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const canWriteActivity = user ? hasUserPermission(user, "activities:write") : false;
  const canAssignHandoff = user ? hasUserPermission(user, "handoffs:assign") : false;

  const [editingLocation, setEditingLocation] = useState(false);
  const [location, setLocation] = useState({ ...emptyLocation });
  const [locationError, setLocationError] = useState("");
  const [savingLocation, setSavingLocation] = useState(false);
  const saveLocation = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = locationSchema.safeParse({ ...location, latitude: location.latitude === "" ? undefined : Number(location.latitude), longitude: location.longitude === "" ? undefined : Number(location.longitude) });
    if (!parsed.success) { setLocationError(parsed.error.issues[0].message); return; }
    setSavingLocation(true); setLocationError("");
    try {
      const res = await fetch(`/api/clients/${params.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ location: parsed.data }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to save location.");
      setEditingLocation(false); await loadClient();
    } catch (error) { setLocationError(error instanceof Error ? error.message : "Failed to save location."); }
    finally { setSavingLocation(false); }
  };
  const [client, setClient] = useState<ClientDetail | null>(null);
  const [staff, setStaff] = useState<{ id: string; name: string; role: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [handoffModal, setHandoffModal] = useState(false);
  const [agreedScope, setAgreedScope] = useState("");
  const [acceptedQuoteRef, setAcceptedQuoteRef] = useState("");
  const [deliveryOwnerId, setDeliveryOwnerId] = useState("");
  const [kickoffDate, setKickoffDate] = useState("");
  const [targetDeliveryDate, setTargetDeliveryDate] = useState("");
  const [handoffNotes, setHandoffNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [handoffError, setHandoffError] = useState("");

  const loadClient = useCallback(async (background = false) => {
    try {
      const res = await fetch(`/api/clients/${params.id}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Client not found.");
      setClient(json.client);
      setError(null);
    } catch (err) {
      if (!background) setError(err instanceof Error ? err.message : "Failed to load client.");
    } finally {
      setLoading(false);
    }
  }, [params.id]);
  useLiveRefresh(["clients", "companies", "activities", "follow-ups", "receipts", "team"], () => loadClient(true), !loading);


  useEffect(() => {
    void Promise.resolve().then(() => loadClient());
    fetch("/api/users")
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((d) => setStaff(d.users || []))
      .catch(() => {});
  }, [loadClient]);

  const openHandoffModal = () => {
    if (!client) return;
    setAgreedScope(client.agreedScope || client.requirement || client.service);
    setAcceptedQuoteRef(client.acceptedQuoteRef || "");
    const firstDelivery = staff.find((s) => s.role === "DELIVERY_STAFF");
    setDeliveryOwnerId(firstDelivery?.id || "");
    setKickoffDate(client.kickoffDate ? client.kickoffDate.slice(0, 10) : "");
    setTargetDeliveryDate(
      client.targetDeliveryDate ? client.targetDeliveryDate.slice(0, 10) : ""
    );
    setHandoffNotes("");
    setHandoffError("");
    setHandoffModal(true);
  };

  const handleCreateHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!client) return;
    setSubmitting(true);
    setHandoffError("");
    try {
      const res = await fetch("/api/handoffs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: client.id,
          agreedScope,
          acceptedQuoteRef: acceptedQuoteRef || null,
          deliveryOwnerId: deliveryOwnerId || null,
          kickoffDate: kickoffDate || null,
          targetDeliveryDate: targetDeliveryDate || null,
          handoffNotes: handoffNotes || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setHandoffError(json.error || "Failed to create delivery handoff.");
        return;
      }
      setHandoffModal(false);
      void loadClient();
    } catch {
      setHandoffError("Network error while creating delivery handoff.");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" />;
  }

  if (error || !client) {
    return (
      <div className="space-y-4">
        <Link
          href="/clients"
          className="inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Clients
        </Link>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error || "Client not found."}
        </div>
      </div>
    );
  }

  const primaryContact =
    client.company.contacts.find((c) => c.isPrimary) || client.company.contacts[0] || null;
  const additionalContacts = client.company.contacts.filter(
    (c) => c.id !== primaryContact?.id && matchesSearch(search, c.name, c.jobTitle, c.phone, c.email, c.whatsappNumber)
  );
  const wonEnquiries = client.company.enquiries.filter((e) => e.stage === "WON" && matchesSearch(search, e.title, e.service, e.stage, e.quotations.map(q => q.quoteRef)));

  const visibleHandoffs = client.handoffs.filter(handoff => matchesSearch(search, handoff.status, handoff.agreedScope, handoff.acceptedQuoteRef, handoff.handoffNotes, handoff.deliveryOwner?.name));
  return (
    <div className="space-y-6">

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            href="/clients"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Clients
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">{client.company.name}<PageHelp page="client-detail" /></h1>
            <RecordDataStatus step="CLIENTS" recordId={client.id} />
            <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-0.5 text-xs font-semibold text-emerald-700">
              {client.clientCode}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <Link
              href={`/companies/${client.company.id}`}
              className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
            >
              <Building2 className="h-3.5 w-3.5" />
              Company Profile
            </Link>
            {client.company.industry && <span>{client.company.industry}</span>}
            {client.company.city && <span>{client.company.city}</span>}
            <span className="inline-flex items-center gap-1">
              <Calendar className="h-3.5 w-3.5" />
              Converted {formatDate(client.convertedAt)}
            </span>
          </div>
          {primaryContact && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600">{primaryContact.name}</span>
              <ContactDirectLinks contact={primaryContact} />
            </div>
          )}
        </div>

        {canAssignHandoff && (
          <button
            type="button"
            onClick={openHandoffModal}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <ClipboardCheck className="h-4 w-4" />
            Create Delivery Handoff
          </button>
        )}
      </div>

      <SearchBox value={search} onChange={setSearch} label="Search this client" placeholder="Contacts, phones, emails, enquiries, quote refs or handoffs…" />

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-2">
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between"><h2 className="text-base font-semibold">Client Location</h2>{user && hasUserPermission(user, "clients:write") && canEditWork(user, client.convertedBy?.id ?? client.company.assignedStaffId) && <button type="button" className="text-xs font-semibold text-indigo-600" onClick={() => { setLocation(locationDraft(client.company)); setLocationError(""); setEditingLocation(true); }}>Edit location</button>}</div>
            <LocationMap company={client.company} name={client.company.name} />
          </div>
          {/* Scope, Quote Ref & Key Dates */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Agreed Scope, Quotation & Key Dates
            </h2>
            <div className="rounded-xl bg-slate-50 p-4 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">Service</span>
                <span className="font-semibold text-slate-900">{client.service}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">
                  Accepted Quote Ref
                </span>
                <span className="font-mono text-xs font-bold text-indigo-700">
                  {client.acceptedQuoteRef || "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-slate-500">
                  Quoted Amount
                </span>
                <span className="text-base font-bold text-emerald-700">
                  {formatCurrency(client.quotedAmount, client.currency)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 text-xs">
                <div>
                  <span className="text-slate-500">Kickoff Date:</span>
                  <div className="font-semibold text-slate-800">
                    {formatDate(client.kickoffDate)}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Target Delivery:</span>
                  <div className="font-semibold text-slate-800">
                    {formatDate(client.targetDeliveryDate)}
                  </div>
                </div>
              </div>
              {(client.agreedScope || client.requirement) && (
                <div className="pt-2 border-t border-slate-200">
                  <div className="text-xs font-semibold text-slate-500">Agreed Scope</div>
                  <p className="mt-1 text-slate-700 whitespace-pre-wrap">
                    {client.agreedScope || client.requirement}
                  </p>
                </div>
              )}
            </div>

            {client.preservedNotes && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800">
                  <FileText className="h-3.5 w-3.5" />
                  Preserved Notes
                </div>
                <p className="mt-1.5 text-sm text-slate-800 whitespace-pre-wrap">
                  {client.preservedNotes}
                </p>
              </div>
            )}
          </div>

          {/* Primary & Additional Contacts */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
            <h2 className="text-base font-semibold text-slate-900">Contacts</h2>
            {primaryContact && matchesSearch(search, primaryContact.name, primaryContact.jobTitle, primaryContact.phone, primaryContact.email, primaryContact.whatsappNumber) ? (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{primaryContact.name}</span>
                  <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                    Primary Contact
                  </span>
                </div>
                {primaryContact.branch && <div className="text-xs text-primary-ink">{primaryContact.branch.name}{primaryContact.branch.city ? ` · ${primaryContact.branch.city}` : ""}{primaryContact.branch.address ? ` · ${primaryContact.branch.address}` : ""}</div>}
                {primaryContact.jobTitle && (
                  <div className="text-slate-500">{primaryContact.jobTitle}</div>
                )}
                <div className="mt-1.5 flex flex-wrap gap-3 text-slate-600">
                  {primaryContact.phone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" />
                      {primaryContact.phone}
                    </span>
                  )}
                  {primaryContact.email && (
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3 w-3" />
                      {primaryContact.email}
                    </span>
                  )}
                </div>
                <div className="mt-2.5">
                  <ContactDirectLinks contact={primaryContact} />
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500">{search ? (additionalContacts.length ? "" : "No contacts match your search.") : "No contacts linked."}</p>
            )}

            {additionalContacts.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="text-[11px] font-semibold uppercase text-slate-500">
                  Additional Contacts
                </div>
                {additionalContacts.map((c) => (
                  <div key={c.id} className="rounded-xl border border-slate-200 p-2.5 text-xs">
                    <div className="font-semibold text-slate-900">{c.name}</div>
                    {c.branch && <div className="text-xs text-primary-ink">{c.branch.name}{c.branch.city ? ` · ${c.branch.city}` : ""}{c.branch.address ? ` · ${c.branch.address}` : ""}</div>}
                    {c.jobTitle && <div className="text-slate-500">{c.jobTitle}</div>}
                    <div className="mt-1 flex flex-wrap gap-3 text-slate-600">
                      {c.phone && <span>{c.phone}</span>}
                      {c.email && <span>{c.email}</span>}
                    </div>
                    <div className="mt-2">
                      <ContactDirectLinks contact={c} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Won Enquiries & Delivery Handoffs */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
            <h2 className="flex items-center gap-1.5 text-base font-semibold text-slate-900">
              <Award className="h-4 w-4 text-emerald-600" />
              Won Enquiries ({wonEnquiries.length})
            </h2>
            {wonEnquiries.map((e) => (
              <Link
                key={e.id}
                href={`/enquiries/${e.id}`}
                className="block rounded-xl border border-slate-200 p-3 text-xs hover:border-indigo-300"
              >
                <div className="font-semibold text-slate-900">{e.title}</div>
                <div className="mt-1 flex justify-between text-slate-500">
                  <span>{e.service}</span>
                  <span className="font-semibold text-slate-800">
                    {formatCurrency(e.quotedAmount, e.currency)}
                  </span>
                </div>
              </Link>
            ))}

            {visibleHandoffs.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Delivery Handoffs</span>
                  <Link href="/handoffs" className="text-xs font-semibold text-indigo-600 hover:underline">
                    Open Workspace →
                  </Link>
                </div>
                {visibleHandoffs.map((h) => (
                  <div key={h.id} className="rounded-xl bg-slate-50 p-3 text-xs">
                    <div className="flex justify-between font-semibold">
                      <span>{h.status.replace("_", " ")}</span>
                      <span>{h.deliveryOwner?.name || "Unassigned"}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-3">
          <h2 className="mb-4 text-base font-semibold text-slate-900">
            Preserved Activity History
          </h2>
          <ActivityTimeline
            activities={client.activities}
            companyId={client.company.id}
            clientId={client.id}
            contacts={client.company.contacts}
            onActivityAdded={loadClient}
            canWrite={canWriteActivity}
          />
        </div>
      </div>

      <Modal open={editingLocation} onClose={() => { if (!savingLocation) setEditingLocation(false); }} title="Client Location" subtitle="Save the full address and client GPS coordinates.">
        <form className="space-y-4" onSubmit={saveLocation}><LocationFields value={location} onChange={setLocation} />{locationError && <p role="alert" className="text-sm text-rose-600">{locationError}</p>}<button type="submit" disabled={savingLocation} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{savingLocation ? "Saving…" : "Save Location"}</button></form>
      </Modal>
      <Modal
        open={handoffModal}
        onClose={() => { if (!submitting) setHandoffModal(false); }}
        title="Create Delivery Handoff"
        subtitle={`Hand off ${client.company.name} (${client.clientCode}) to Delivery`}
      >
        <form onSubmit={handleCreateHandoff} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Delivery Owner
              </label>
              <select
                value={deliveryOwnerId}
                onChange={(e) => setDeliveryOwnerId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.role.replace("_", " ")})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Accepted Quote Ref
              </label>
              <input
                type="text"
                value={acceptedQuoteRef}
                onChange={(e) => setAcceptedQuoteRef(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Kickoff Date
              </label>
              <input
                type="date"
                value={kickoffDate}
                onChange={(e) => setKickoffDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Target Delivery Date
              </label>
              <input
                type="date"
                value={targetDeliveryDate}
                onChange={(e) => setTargetDeliveryDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Agreed Scope *
            </label>
            <textarea
              rows={3}
              value={agreedScope}
              onChange={(e) => setAgreedScope(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Handoff Notes
            </label>
            <textarea
              rows={2}
              value={handoffNotes}
              onChange={(e) => setHandoffNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>
          {handoffError && <p role="alert" className="text-xs font-medium text-rose-600">{handoffError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setHandoffModal(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Creating..." : "Initiate Handoff"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
