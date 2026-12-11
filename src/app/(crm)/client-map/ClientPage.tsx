"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { hasUserPermission } from "@/lib/rbac";
import { PageHelp } from "@/components/PageHelp";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MapPinned, Search, RefreshCw } from "lucide-react";
import { useAuth } from "@/components/AppShell";
import { LocationFields, emptyLocation, locationDraft } from "@/components/ClientLocation";
import { AdminLocationMap } from "@/components/AdminLocationMap";
import type { PlaceResult } from "@/lib/place-search";
import type { Coordinates } from "@/lib/location";
import { Modal } from "@/components/Modal";
import { filterMapLocations, type MapFilters, type MapLocation } from "@/lib/client-map";
import { getCurrentCoordinates, hasCoordinates, locationSchema } from "@/lib/location";
import { INDIA_CITIES, INDIA_STATES } from "@/lib/india-locations";
import { formatDate } from "@/lib/utils";

const initialFilters: MapFilters = { search: "", industry: "", state: "", city: "", staffId: "", source: "", gps: "saved", radius: "", center: null };
const inputClass = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal text-slate-700";

export default function ClientMapPage() {
  const { user, loading: authLoading } = useAuth();
  const canReadMap = !!user && hasUserPermission(user, "clients:read");
  const [locations, setLocations] = useState<MapLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<MapFilters>({ ...initialFilters });
  const [selectedId, setSelectedId] = useState("");
  const [centerName, setCenterName] = useState("");
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [editing, setEditing] = useState<MapLocation | null>(null);
  const [draft, setDraft] = useState({ ...emptyLocation });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeResults, setPlaceResults] = useState<PlaceResult[]>([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false);
  const [placeError, setPlaceError] = useState("");

  const load = useCallback(async (signal?: AbortSignal, background = false) => {
    if (!background) setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/client-map", { cache: "no-store", signal });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to load client locations.");
      setLocations(data.locations);
    } catch (error) {
      if (!signal?.aborted) setError(error instanceof Error ? error.message : "Unable to load locations.");
    } finally { if (!signal?.aborted) setLoading(false); }
  }, []);
  useLiveRefresh(["data", "leads", "enquiries", "clients", "companies", "team"], signal => load(signal, true));

  useEffect(() => {
    if (!canReadMap) return;
    const controller = new AbortController();
    void Promise.resolve().then(() => load(controller.signal));
    const refresh = () => { void load(controller.signal, true); };
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") refresh(); }, 30000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [canReadMap, load]);

  const filtered = filterMapLocations(locations, filters);
  const selected = filtered.find((location) => location.id === selectedId) || filtered[0];
  const states = [...new Set([...INDIA_STATES, ...locations.map((location) => location.state).filter((value): value is string => !!value)])].sort();
  // Populate from the state/city directory even before any CRM records exist.
  const directoryCities = filters.state ? INDIA_CITIES[filters.state] || [] : Object.values(INDIA_CITIES).flat();
  const savedCities = locations.filter((location) => !filters.state || location.state?.trim().toLowerCase() === filters.state.trim().toLowerCase()).map((location) => location.city?.trim()).filter((value): value is string => !!value);
  const cities = [...new Set([...directoryCities, ...savedCities])].sort();
  const industries = [...new Set(locations.map((location) => location.industry).filter((value): value is string => !!value))].sort();
  const people = [...new Map(locations.flatMap((location) => location.locationUpdatedBy ? [[location.locationUpdatedBy.id, location.locationUpdatedBy] as const] : [])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const updateFilter = (key: keyof MapFilters, value: string) => setFilters((previous) => ({ ...previous, [key]: value }));
  const chooseCenter = useCallback((center: Coordinates, label: string) => {
    setFilters((previous) => ({ ...previous, center, radius: previous.radius || "10", state: "", city: "" }));
    setCenterName(label); setLocationError(""); setSelectedId("");
  }, []);
  const chooseMapPoint = useCallback((point: Coordinates) => {
    chooseCenter(point, `Map point (${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)})`);
  }, [chooseCenter]);
  const searchPlaces = async (event: React.FormEvent) => {
    event.preventDefault(); setSearchingPlaces(true); setPlaceError(""); setPlaceResults([]);
    try {
      const response = await fetch(`/api/client-map/places?q=${encodeURIComponent(placeQuery.trim())}`);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Unable to find this place.");
      setPlaceResults(data.places);
      if (!data.places.length) setPlaceError("No places found. Try city and state, or click a point on the map.");
    } catch (error) { setPlaceError(error instanceof Error ? error.message : "Place search unavailable."); }
    finally { setSearchingPlaces(false); }
  };
  const currentCenter = async () => {
    setLocating(true); setLocationError("");
    try { const center = await getCurrentCoordinates(); chooseCenter(center, "My current location"); setPlaceResults([]); }
    catch (error) { setLocationError(error instanceof Error ? error.message : "Location unavailable."); }
    finally { setLocating(false); }
  };
  const saveLocation = async (event: React.FormEvent) => {
    event.preventDefault(); if (!editing) return;
    const parsed = locationSchema.safeParse({ ...draft, latitude: draft.latitude === "" ? undefined : Number(draft.latitude), longitude: draft.longitude === "" ? undefined : Number(draft.longitude) });
    if (!parsed.success) { setSaveError(parsed.error.issues[0].message); return; }
    setSaving(true); setSaveError("");
    try {
      const response = await fetch(`/api/companies/${editing.id}/location`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Failed to save location.");
      setSelectedId(editing.id); setEditing(null); await load();
    } catch (error) { setSaveError(error instanceof Error ? error.message : "Unable to save location."); }
    finally { setSaving(false); }
  };

  if (authLoading) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!canReadMap) return <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">Client Map access is unavailable for this account.</p>;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900"><MapPinned className="h-6 w-6 text-indigo-600" />Client Map<PageHelp page="client-map" /></h1><p className="mt-1 text-sm text-slate-500">Client and company locations available to you and your reporting team.</p></div><div className="flex gap-2"><Link href="/clients" className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white">Add Client</Link><button type="button" disabled={loading} onClick={() => void load()} className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm disabled:opacity-50"><RefreshCw className="h-4 w-4" />Refresh</button></div></div>
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
      <form onSubmit={searchPlaces} className="space-y-3 border-b border-slate-100 pb-4">
        <label htmlFor="map-place-query" className="block text-sm font-semibold text-slate-900">Search another location</label>
        <div className="flex flex-col gap-2 sm:flex-row"><input id="map-place-query" required minLength={3} maxLength={180} value={placeQuery} onChange={(e) => { setPlaceQuery(e.target.value); setPlaceResults([]); setPlaceError(""); }} placeholder="e.g. Fairlands, Salem or Kochi, Kerala" className={inputClass} /><button type="submit" disabled={searchingPlaces} className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{searchingPlaces ? "Searching…" : "Find location"}</button></div>
        <p className="text-xs text-slate-500">Choose a place below, or use current location. Results show your saved CRM data around that point.</p>
        {placeError && <p role="alert" className="text-sm text-rose-600">{placeError}</p>}
        {placeResults.length > 0 && <ul aria-label="Place search results" className="divide-y divide-slate-100 rounded-xl border border-slate-200">{placeResults.map((place) => <li key={place.id}><button type="button" onClick={() => { chooseCenter(place, place.label); setPlaceResults([]); }} className="w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-indigo-50">{place.label}<span className="mt-1 block text-xs font-semibold text-indigo-600">Search CRM records around this place →</span></button></li>)}</ul>}
        <p className="text-[11px] text-slate-400">Place search: <a href="https://photon.komoot.io" target="_blank" rel="noopener noreferrer" className="underline">Photon</a> / <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" className="underline">OpenStreetMap</a></p>
      </form>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="space-y-1 text-xs font-semibold text-slate-600"><span className="flex items-center gap-1"><Search className="h-3 w-3" />Search</span><input placeholder="Company, address, client code…" className={inputClass} value={filters.search} onChange={(e) => updateFilter("search", e.target.value)} /></label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Industry<input list="map-industries" placeholder="e.g. Textile" className={inputClass} value={filters.industry} onChange={(e) => updateFilter("industry", e.target.value)} /><datalist id="map-industries">{industries.map((industry) => <option key={industry} value={industry} />)}</datalist></label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">State<select className={inputClass} value={filters.state} onChange={(e) => { setFilters((previous) => ({ ...previous, state: e.target.value, city: "", center: null, radius: "" })); setCenterName(""); setLocationError(""); }}><option value="">All states</option>{states.map((state) => <option key={state}>{state}</option>)}</select></label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">City<select className={inputClass} value={filters.city} onChange={(e) => { setFilters((previous) => ({ ...previous, city: e.target.value, center: null, radius: "" })); setCenterName(""); setLocationError(""); }}><option value="">All cities</option>{cities.map((city) => <option key={city}>{city}</option>)}</select></label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Location saved by<select className={inputClass} value={filters.staffId} onChange={(e) => updateFilter("staffId", e.target.value)}><option value="">Everyone</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Saved by role<select className={inputClass} value={filters.source} onChange={(e) => updateFilter("source", e.target.value)}><option value="">All roles</option><option value="admin">Admin</option><option value="staff">Staff / Manager</option><option value="unknown">Earlier records (not recorded)</option></select></label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Location status<select className={inputClass} value={filters.gps} onChange={(e) => updateFilter("gps", e.target.value)}><option value="saved">Saved GPS locations</option><option value="missing">Location missing</option><option value="">All records</option></select></label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Distance<select className={inputClass} value={filters.radius} onChange={(e) => updateFilter("radius", e.target.value)}><option value="">Any distance</option>{[1, 5, 10, 25, 50, 100].map((km) => <option key={km} value={km}>Within {km} km</option>)}</select></label>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs"><button type="button" disabled={locating} onClick={currentCenter} className="rounded-lg bg-indigo-50 px-3 py-2 font-semibold text-indigo-700 disabled:opacity-50">{locating ? "Getting location…" : "Use my current location"}</button><span className="text-slate-500">Search centre: {centerName || "Choose current location or a saved location"}</span><button type="button" onClick={() => { setFilters({ ...initialFilters }); setCenterName(""); setLocationError(""); setPlaceResults([]); setPlaceQuery(""); setPlaceError(""); }} className="font-semibold text-indigo-600">Reset filters</button></div>
      {filters.radius && !filters.center && <p className="text-xs text-amber-700">Choose a search centre to apply the distance filter.</p>}
      {filters.radius && filters.center && <p className="text-xs text-slate-500">Straight-line distance from {centerName}; records without GPS are excluded.</p>}
      {locationError && <p role="alert" className="text-sm text-rose-600">{locationError}</p>}
    </div>
    <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold text-slate-900">Location overview</h2><span className="text-xs text-slate-500">{filtered.filter(hasCoordinates).length} matching pins · Auto-refresh every 30 seconds</span></div>
      <AdminLocationMap locations={filtered} center={filters.center} radiusKm={filters.center && filters.radius ? Number(filters.radius) : null} selectedId={selected?.id || ""} onSelect={setSelectedId} onChooseCenter={chooseMapPoint} />
    </div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{error}</p>}
    {loading && <p role="status" className="text-sm text-slate-500">Loading CRM locations…</p>}
    <p className="text-sm text-slate-500">{filtered.length} matching locations · {locations.filter(hasCoordinates).length} saved GPS locations · {locations.filter((location) => !hasCoordinates(location)).length} missing</p>
      {!selected ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">No saved CRM records match this area and these filters. Try another location, increase the radius, or reset filters. Records need saved GPS coordinates to appear on the map.</div> : <div className="grid gap-5 lg:grid-cols-5">
        <div className="max-h-[650px] space-y-2 overflow-y-auto lg:col-span-2">{filtered.map((location) => <button type="button" key={location.id} onClick={() => setSelectedId(location.id)} className={`w-full rounded-xl border bg-white p-4 text-left transition ${selected.id === location.id ? "border-indigo-500 ring-1 ring-indigo-500" : "border-slate-200 hover:border-indigo-300"}`}><div className="flex items-start justify-between gap-2"><span className="text-sm font-semibold text-slate-900">{location.name}</span>{location.distance !== null && <span className="shrink-0 text-xs font-semibold text-indigo-600">{location.distance.toFixed(2)} km</span>}</div><p className="mt-1 text-xs text-slate-500">{[location.industry, location.city, location.state].filter(Boolean).join(" · ") || "Address not saved"}</p><p className="mt-2 text-xs text-slate-500">Saved by: {location.locationUpdatedBy?.name || "Not recorded (earlier record)"}</p><span className={`mt-2 inline-block rounded-md px-2 py-1 text-[10px] font-semibold ${hasCoordinates(location) ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>{hasCoordinates(location) ? "GPS saved" : "Location missing"}</span></button>)}</div>
        <div className="self-start space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:sticky lg:top-5 lg:col-span-3"><div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-900">{selected.name}</h2><p className="text-xs text-slate-500">{selected.industry || "Industry not set"}{selected.client ? ` · ${selected.client.clientCode}` : " · Company"}</p></div><button type="button" className="shrink-0 text-xs font-semibold text-indigo-600" onClick={() => { setDraft(locationDraft(selected)); setEditing(selected); setSaveError(""); }}>{hasCoordinates(selected) ? "Edit location" : "Add location"}</button></div><p className="text-sm text-slate-600">{[selected.address, selected.city, selected.state, selected.postalCode, selected.country].filter(Boolean).join(", ")}</p>{hasCoordinates(selected) && <a className="block text-xs font-semibold text-indigo-600" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${selected.latitude},${selected.longitude}`}>Open in Google Maps ↗</a>}<div className="space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-500"><p>Location saved by: {selected.locationUpdatedBy?.name || "Not recorded (earlier record)"}</p>{selected.locationUpdatedAt && <p>Updated: {formatDate(selected.locationUpdatedAt)}</p>}<p>Assigned staff: {selected.assignedStaff?.name || "Unassigned"}</p></div><div className="flex flex-wrap gap-3 text-xs font-semibold text-indigo-600"><Link href={selected.client ? `/clients/${selected.client.id}` : `/companies/${selected.id}`}>Open profile →</Link>{hasCoordinates(selected) && <button type="button" onClick={() => { if (hasCoordinates(selected)) { chooseCenter({ latitude: selected.latitude, longitude: selected.longitude }, selected.name); } }}>Search around this location</button>}</div></div>
      </div>}
    <Modal open={!!editing} onClose={() => { if (!saving) setEditing(null); }} title={`Location: ${editing?.name || ""}`}><form onSubmit={saveLocation} className="space-y-4"><LocationFields value={draft} onChange={setDraft} />{saveError && <p role="alert" className="text-sm text-rose-600">{saveError}</p>}<button disabled={saving} className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save Location"}</button></form></Modal>
  </div>;
}
