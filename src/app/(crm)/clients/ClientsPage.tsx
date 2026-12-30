"use client";

import { AddPageRecordsToCampaign } from "@/components/CampaignRecordActions";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import { RecordDataStatus } from "@/components/RecordDataStatus";
import { PageHelp } from "@/components/PageHelp";
import { PlanLimitBanner, usePlanLimit } from "@/components/PlanLimitBanner";
import { DashboardCalendar } from "@/components/DashboardCalendar";
import { WorkflowActions } from "@/components/WorkflowActions";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ClientProfileForm } from "@/components/ClientProfileForm";
import { BriefcaseBusiness, Search, Building2, MapPin, Calendar, Trash2 } from "lucide-react";
import { toast } from "react-toastify";
import { LocationMap } from "@/components/ClientLocation";
import { getCurrentCoordinates, hasCoordinates, type Coordinates, type LocationCompany } from "@/lib/location";
import { useAuth } from "@/components/AppShell";
import { canDeleteAllClients, hasUserPermission } from "@/lib/rbac";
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
  const { user } = useAuth();
  const canCreate = user ? hasUserPermission(user, "clients:write") : false;

  const canDelete = user && hasUserPermission(user, "clients:delete");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [clients, setClients] = useState<ClientRow[]>([]);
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

  const [deletingAll, setDeletingAll] = useState(false);

  async function deleteAllClients() {
    if (deletingAll || deletingId) return;
    const confirmation = window.prompt(
      "Permanently delete ALL clients in this organization, including those hidden by filters? Linked activities and delivery handoffs will also be deleted. Companies and enquiries will remain. Type DELETE ALL to confirm."
    );
    if (confirmation !== "DELETE ALL") return;
    setDeletingAll(true);
    try {
      const response = await fetch("/api/clients", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to delete clients.");
      setClients([]);
      setSelectedMapId("");
      toast.success(`Deleted ${data.count} client profiles.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to delete clients.");
    } finally {
      setDeletingAll(false);
    }
  }

  async function deleteClient(client: ClientRow) {
    if (deletingId || !window.confirm(
      `Delete the client profile for ${client.company.name}? This permanently removes its linked activities and delivery handoffs. The company and enquiries will remain.`
    )) return;

    setDeletingId(client.id);
    try {
      const response = await fetch(`/api/clients/${client.id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Unable to delete client.");
      }
      setClients(rows => rows.filter(row => row.id !== client.id));
      setSelectedMapId(id => id === client.id ? "" : id);
      toast.success("Client profile deleted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to delete client.");
    } finally {
      setDeletingId(null);
    }
  }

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
      const res = await fetch(`/api/clients?${params.toString()}`, { cache: "no-store", signal });
      const json = await res.json().catch(() => ({}));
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
  useLiveRefresh(["clients", "enquiries", "companies", "contacts", "team"], signal => loadClients(signal));


  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => loadClients(controller.signal));
    return () => controller.abort();
  }, [loadClients]);

  const mappedClients = clients.filter((c) => hasCoordinates(c.company));
  const mapClient = mappedClients.find((c) => c.id === selectedMapId) || mappedClients[0];
  const useCurrentCenter = async () => {
    setLocating(true); setFilterError("");
    try { setCenter(await getCurrentCoordinates()); setCenterLabel("My current location"); }
    catch (error) { setFilterError(error instanceof Error ? error.message : "Location unavailable."); }
    finally { setLocating(false); }
  };
  const limit = usePlanLimit("Client", clients.length);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Clients<PageHelp page="clients" /></h1>
          <p className="text-sm text-slate-500">
            Client profiles with preserved quotation details, agreed scope, and delivery handoffs.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AddPageRecordsToCampaign type="client" />
          <Link
            href="/handoffs"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Delivery Handoffs
          </Link>
          {canCreate && <ClientProfileForm disabled={limit.atLimit} disabledTitle={limit.limitTitle} onSaved={() => { void limit.refreshUsage(); }} />}
          {user && canDelete && canDeleteAllClients(user) && (
            <button
              type="button"
              disabled={loading || deletingAll || deletingId !== null || !clients.length}
              onClick={() => void deleteAllClients()}
              className="inline-flex items-center gap-2 rounded-xl border border-rose-200 px-4 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
            >
              <Trash2 size={16} /> {deletingAll ? "Deleting..." : "Delete All"}
            </button>
          )}
        </div>
      </div>

      <PlanLimitBanner {...limit} resource="Client" />

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input aria-label="Search clients"
            type="search"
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
              <div key={client.id} className="rounded-2xl border border-slate-200 bg-white">
              <Link
                href={`/clients/${client.id}`}
                className="flex flex-col justify-between rounded-2xl p-5 hover:bg-emerald-50/30 transition"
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
                    <RecordDataStatus step="CLIENTS" recordId={client.id} />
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
              <div className="flex flex-wrap items-center gap-2 px-5 pb-4">
                <WorkflowActions step="CLIENTS" recordId={client.id} />
                {canDelete && (
                  <button
                    type="button"
                    aria-label={`Delete client ${client.company.name}`}
                    disabled={deletingAll || deletingId !== null}
                    onClick={() => void deleteClient(client)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  >
                    <Trash2 size={14} />
                    {deletingId === client.id ? "Deleting..." : "Delete"}
                  </button>
                )}
              </div>
              </div>
            );
          })}
        </div>
      )}


      <DashboardCalendar step="CLIENTS" />
    </div>
  );
}
