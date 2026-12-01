"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BriefcaseBusiness, Search, Building2, MapPin, Calendar, Plus } from "lucide-react";
import { LocationFields, LocationMap, emptyLocation, locationDraft } from "@/components/ClientLocation";
import { getCurrentCoordinates, hasCoordinates, locationSchema, type Coordinates, type LocationCompany } from "@/lib/location";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { hasPermission } from "@/lib/rbac";
import { formatCurrency, formatDate } from "@/lib/utils";

interface ClientRow {
  distanceKm?: number | null;
  id: string;
  clientCode: string;
  service: string;
  acceptedQuoteRef?: string | null;
  quotedAmount?: string | number | null;
  currency: string;
  status: string;
  convertedAt: string;
  company: LocationCompany & {
    id: string;
    name: string;
    city?: string | null;
    industry?: string | null;
    assignedStaff?: { name: string } | null;
    enquiries: { id: string; title: string }[];
  };
  handoffs: Array<{
    id: string;
    status: string;
    deliveryOwner?: { name: string } | null;
  }>;
  _count: { activities: number };
}

export default function ClientsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const canCreate = user ? hasPermission(user.role, "clients:write") : false;

  const [clients, setClients] = useState<ClientRow[]>([]);
  const [companies, setCompanies] = useState<
    (LocationCompany & { id: string; name: string; client?: { id: string } | null })[]
  >([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [industryFilter, setIndustryFilter] = useState("");
  const [radius, setRadius] = useState("");
  const [center, setCenter] = useState<Coordinates | null>(null);
  const [centerLabel, setCenterLabel] = useState("");
  const [filterError, setFilterError] = useState("");
  const [locating, setLocating] = useState(false);
  const [selectedMapId, setSelectedMapId] = useState("");
  const [step, setStep] = useState(1);
  const [location, setLocation] = useState({ ...emptyLocation });

  // Add Client Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<"EXISTING_COMPANY" | "NEW_COMPANY">("EXISTING_COMPANY");
  const [companyId, setCompanyId] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [industry, setIndustry] = useState("");
  const [service, setService] = useState("");
  const [acceptedQuoteRef, setAcceptedQuoteRef] = useState("");
  const [quotedAmount, setQuotedAmount] = useState("");
  const [agreedScope, setAgreedScope] = useState("");
  const [kickoffDate, setKickoffDate] = useState("");
  const [targetDeliveryDate, setTargetDeliveryDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadClients = useCallback(async (signal?: AbortSignal) => {
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter) params.set("status", statusFilter);
      if (industryFilter.trim()) params.set("industry", industryFilter.trim());
      if (center && radius) {
        params.set("latitude", String(center.latitude));
        params.set("longitude", String(center.longitude));
        params.set("radiusKm", radius);
      }
      const res = await fetch(`/api/clients?${params.toString()}`, { signal });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load clients.");
      setClients(json.clients || []);
      setFilterError("");
    } catch (error) {
      if (signal?.aborted) return;
      setClients([]);
      setFilterError(error instanceof Error ? error.message : "Unable to load clients.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [search, statusFilter, industryFilter, center, radius]);

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadClients(controller.signal));
    return () => controller.abort();
  }, [loadClients]);

  const loadAvailableCompanies = async () => {
    const res = await fetch("/api/companies");
    if (res.ok) {
      const json = await res.json();
      const all = json.companies || [];
      setCompanies(all);
      const nonClients = all.filter((c: { client?: unknown }) => !c.client);
      if (nonClients.length > 0) {
        setCompanyId(nonClients[0].id);
        setMode("EXISTING_COMPANY");
      } else {
        setMode("NEW_COMPANY");
      }
    }
  };

  const openCreate = () => {
    setStep(1);
    setLocation({ ...emptyLocation });
    setCompanyName("");
    setIndustry("");
    setService("");
    setAcceptedQuoteRef("");
    setQuotedAmount("");
    setAgreedScope("");
    setKickoffDate("");
    setTargetDeliveryDate("");
    setFormError(null);
    void loadAvailableCompanies();
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step === 1) {
      const existing = companies.find((c) => c.id === companyId);
      if (location.address === "" && location.latitude === "") setLocation(mode === "EXISTING_COMPANY" && existing ? locationDraft(existing) : { ...location });
      setStep(2); setFormError(null); return;
    }
    const validated = locationSchema.safeParse({ ...location, latitude: location.latitude === "" ? undefined : Number(location.latitude), longitude: location.longitude === "" ? undefined : Number(location.longitude) });
    if (!validated.success) { setFormError(validated.error.issues[0].message); return; }
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          location: validated.data,
          mode,
          companyId: mode === "EXISTING_COMPANY" ? companyId : null,
          companyName: mode === "NEW_COMPANY" ? companyName : null,
          industry: mode === "NEW_COMPANY" ? industry || null : null,
          city: mode === "NEW_COMPANY" ? validated.data.city : null,
          service,
          acceptedQuoteRef: acceptedQuoteRef || null,
          quotedAmount: quotedAmount ? Number(quotedAmount) : null,
          agreedScope: agreedScope || null,
          kickoffDate: kickoffDate || null,
          targetDeliveryDate: targetDeliveryDate || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Failed to create client.");
        return;
      }
      setModalOpen(false);
      router.push(`/clients/${json.client.id}`);
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const mappedClients = clients.filter((c) => hasCoordinates(c.company));
  const mapClient = mappedClients.find((c) => c.id === selectedMapId) || mappedClients[0];
  const useCurrentCenter = async () => {
    setLocating(true); setFilterError("");
    try { setCenter(await getCurrentCoordinates()); setCenterLabel("My current location"); }
    catch (error) { setFilterError(error instanceof Error ? error.message : "Location unavailable."); }
    finally { setLocating(false); }
  };
  const nonClientCompanies = companies.filter((c) => !c.client);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Clients</h1>
          <p className="text-sm text-slate-500">
            Client profiles with preserved quotation details, agreed scope, and delivery handoffs.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/handoffs"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Delivery Handoffs
          </Link>
          {canCreate && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              Add Client
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search client code, company, quote ref, service..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="ON_HOLD">On Hold</option>
          <option value="COMPLETED">Completed</option>
        </select>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">Find clients nearby</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <input aria-label="Industry filter" placeholder="Industry, e.g. Textile" value={industryFilter} onChange={(e) => setIndustryFilter(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm" />
          <select aria-label="Distance radius" value={radius} onChange={(e) => setRadius(e.target.value)} className="rounded-xl border border-slate-200 px-3 py-2 text-sm"><option value="">Any distance</option>{[1, 5, 10, 25, 50, 100].map((km) => <option key={km} value={km}>Within {km} km</option>)}</select>
          <button type="button" disabled={locating} onClick={useCurrentCenter} className="rounded-xl bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 disabled:opacity-50">{locating ? "Getting location…" : "Use my current location"}</button>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500"><span>Search centre: {centerLabel || "Choose your location or a saved client below"}</span>{center && <button type="button" onClick={() => { setCenter(null); setCenterLabel(""); setRadius(""); }} className="text-indigo-600">Clear centre</button>}</div>
        {radius && !center && <p className="text-xs text-amber-700">Set a search centre to apply the distance filter.</p>}
        {radius && center && <p className="text-xs text-slate-500">Straight-line distance. Clients without saved GPS coordinates are excluded.</p>}
        {filterError && <p role="alert" className="text-sm text-rose-600">{filterError}</p>}
      </div>
      {mapClient && <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-3">
        <div className="space-y-2"><h2 className="text-sm font-semibold">Client locations ({mappedClients.length})</h2><select aria-label="Client to show on map" className="w-full rounded-xl border border-slate-200 p-2 text-sm" value={mapClient.id} onChange={(e) => setSelectedMapId(e.target.value)}>{mappedClients.map((c) => <option key={c.id} value={c.id}>{c.company.name}{c.distanceKm != null ? ` · ${c.distanceKm.toFixed(2)} km` : ""}</option>)}</select><Link className="block text-xs font-semibold text-indigo-600" href={`/clients/${mapClient.id}`}>Open client profile →</Link><button type="button" className="text-xs font-semibold text-indigo-600" onClick={() => { if (hasCoordinates(mapClient.company)) { setCenter({ latitude: mapClient.company.latitude, longitude: mapClient.company.longitude }); setCenterLabel(mapClient.company.name); } }}>Use this client as search centre</button></div>
        <div className="md:col-span-2"><LocationMap company={mapClient.company} name={mapClient.company.name} /></div>
      </div>}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-slate-200 bg-white" />
          ))}
        </div>
      ) : clients.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-14 text-center">
          <BriefcaseBusiness className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">No clients found</p>
          <p className="mt-1 text-xs text-slate-500">
            Add an existing company as a client or convert a Won enquiry.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {clients.map((client) => {
            const latestHandoff = client.handoffs?.[0];
            return (
              <Link
                key={client.id}
                href={`/clients/${client.id}`}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs hover:border-emerald-300 transition"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                      {client.clientCode}
                    </span>
                    <span className="text-xs font-bold text-slate-900">
                      {formatCurrency(client.quotedAmount, client.currency)}
                    </span>
                  </div>
                  <h2 className="mt-3 flex items-center gap-2 text-base font-bold text-slate-900">
                    <Building2 className="h-4 w-4 text-slate-400" />
                    {client.company.name}
                  </h2>
                  <p className="mt-1 text-xs font-medium text-indigo-600">{client.service}</p>
                  <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-500">
                    {client.company.city && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3" />
                        {client.company.city}
                      </span>
                    )}
                    {client.company.industry && <span>{client.company.industry}</span>}
                    {client.distanceKm != null && <span>{client.distanceKm.toFixed(2)} km away</span>}
                    <span>{client.company.enquiries.length} won enquiries</span>
                  </div>
                  {latestHandoff && (
                    <div className="mt-2.5 inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                      Handoff: {latestHandoff.status.replace("_", " ")}
                      {latestHandoff.deliveryOwner
                        ? ` (${latestHandoff.deliveryOwner.name})`
                        : ""}
                    </div>
                  )}
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    {formatDate(client.convertedAt)}
                  </span>
                  <span>{client._count.activities} activities</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Add Client Profile"
        subtitle="Step 1: Client details · Step 2: Full location"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="flex gap-2 text-xs font-semibold"><span className={step === 1 ? "text-indigo-700" : "text-slate-400"}>1. Client Details</span><span>→</span><span className={step === 2 ? "text-indigo-700" : "text-slate-400"}>2. Full Location</span></div>
          {step === 1 ? <>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => { setMode("EXISTING_COMPANY"); setLocation({ ...emptyLocation }); }}
              disabled={nonClientCompanies.length === 0}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                mode === "EXISTING_COMPANY"
                  ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 text-slate-600"
              } disabled:opacity-50`}
            >
              Existing Company ({nonClientCompanies.length})
            </button>
            <button
              type="button"
              onClick={() => { setMode("NEW_COMPANY"); setLocation({ ...emptyLocation }); }}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                mode === "NEW_COMPANY"
                  ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 text-slate-600"
              }`}
            >
              New Company
            </button>
          </div>

          {mode === "EXISTING_COMPANY" ? (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Company *</label>
              <select
                value={companyId}
                onChange={(e) => { setCompanyId(e.target.value); setLocation({ ...emptyLocation }); }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                required
              >
                {nonClientCompanies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Company Name *
                </label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">Industry</label>
                <input
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">Service *</label>
              <input
                type="text"
                value={service}
                onChange={(e) => setService(e.target.value)}
                placeholder="e.g. CRM Implementation"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Quote Ref
              </label>
              <input
                type="text"
                value={acceptedQuoteRef}
                onChange={(e) => setAcceptedQuoteRef(e.target.value)}
                placeholder="QT-2026-1001"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Amount (INR)
              </label>
              <input
                type="number"
                min={0}
                value={quotedAmount}
                onChange={(e) => setQuotedAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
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
                Target Delivery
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
            <label className="mb-1 block text-xs font-semibold text-slate-700">Agreed Scope</label>
            <textarea
              rows={2}
              value={agreedScope}
              onChange={(e) => setAgreedScope(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
            />
          </div>

          </> : <LocationFields value={location} onChange={setLocation} />}

          {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}
          <div className="flex justify-end gap-2">
            {step === 2 && <button type="button" disabled={submitting} onClick={() => setStep(1)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm">Back</button>}
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Creating..." : step === 1 ? "Next: Add Location" : "Create Client"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
