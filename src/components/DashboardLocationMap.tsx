"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LocateFixed, MapPinned, RefreshCw } from "lucide-react";
import { AdminLocationMap } from "@/components/AdminLocationMap";
import { getCurrentCoordinates, type Coordinates } from "@/lib/location";
import { LOCATION_CATEGORIES, filterDashboardLocations, groupDashboardLocations, type DashboardMapRecord, type LocationCategory } from "@/lib/dashboard-map";
import { useAuth } from "@/components/AppShell";
import { isLeadership } from "@/lib/organization";

export function DashboardLocationMap() {
  const { user } = useAuth();
  const canFilterStaff = !!user && isLeadership(user);
  const [staffId, setStaffId] = useState("");
  const [locations, setLocations] = useState<DashboardMapRecord[]>([]);
  const [category, setCategory] = useState<LocationCategory | "">("");
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(0);
  const [center, setCenter] = useState<Coordinates | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const handleCurrentLocation = async () => {
    setLocating(true); setLocationError("");
    try { setCenter(await getCurrentCoordinates()); setSelectedId(""); }
    catch (error) { setLocationError(error instanceof Error ? error.message : "Unable to get your current location."); }
    finally { setLocating(false); }
  };
  const requestId = useRef(0);
  const load = useCallback(async (signal?: AbortSignal) => {
    if (signal?.aborted) return;
    const id = ++requestId.current;
    const current = () => !signal?.aborted && id === requestId.current;
    try {
      const response = await fetch("/api/dashboard/map", { cache: "no-store", signal });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load locations.");
      if (current()) {
        setError("");
        setLocations(previous => JSON.stringify(previous) === JSON.stringify(data.locations) ? previous : data.locations);
        setMissing(data.missing);
      }
    } catch (error) {
      if (current()) { setError(error instanceof Error ? error.message : "Unable to load locations."); }
    } finally { if (current()) setLoading(false); }
  }, []);
  useLiveRefresh(["data", "leads", "enquiries", "clients", "companies", "team"], load, "changes-only");

  useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => load(controller.signal));
    return () => controller.abort();
  }, [load]);

  const people = [...new Map(locations.flatMap(location => location.savedBy ? [[location.savedBy.id, location.savedBy] as const] : [])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const filtered = filterDashboardLocations(locations, category, canFilterStaff ? staffId : "");
  const staffLocations = filterDashboardLocations(locations, "", canFilterStaff ? staffId : "");
  const pins = groupDashboardLocations(filtered);
  const selected = pins.find(pin => pin.id === selectedId);
  return <section className="min-w-0 space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><MapPinned className="h-5 w-5 text-indigo-600" />Location overview</h2>
      <div className="flex flex-wrap items-center gap-2">
        {canFilterStaff && <select aria-label="Filter locations saved by staff" value={staffId} onChange={event => { setStaffId(event.target.value); setSelectedId(""); }} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="">All staff locations</option>
          {people.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>}
        <button type="button" disabled={locating} onClick={() => void handleCurrentLocation()} className="inline-flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-sm font-semibold text-indigo-700 disabled:opacity-50"><LocateFixed className="h-4 w-4" />{locating ? "Getting location…" : "Use my current location"}</button>
        {center && <button type="button" onClick={() => { setCenter(null); setSelectedId(""); }} className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-600">Show all locations</button>}
        <select aria-label="Filter map by record type" value={category} onChange={event => { setCategory(event.target.value as LocationCategory | ""); setSelectedId(""); }} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
          <option value="">All locations</option>
          {Object.entries(LOCATION_CATEGORIES).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
        </select>
        <button type="button" aria-label="Refresh locations" disabled={loading} onClick={() => void load()} className="rounded-xl border border-slate-200 p-2 text-slate-600 disabled:opacity-50"><RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /></button>
      </div>
    </div>
    <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-600">
      {Object.entries(LOCATION_CATEGORIES).map(([key, value]) => <span key={key} className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ backgroundColor: value.color }} />{value.label} ({staffLocations.filter(location => location.category === key).length})</span>)}
    </div>
    {canFilterStaff && <p className="text-xs text-slate-500">Filter by the staff member who last saved the location. Earlier locations without a recorded saver appear under All staff locations.</p>}
    {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
    {locationError && <p role="alert" className="text-sm text-rose-600">{locationError}</p>}
    {loading ? <div role="status" className="flex h-[420px] items-center justify-center rounded-xl bg-slate-50 text-sm text-slate-500">Loading locations…</div> : <>
      <AdminLocationMap locations={pins} center={center} centerLabel="My current location" radiusKm={null} selectedId={selected?.id} onSelect={id => {
        setSelectedId(id);
        const pin = pins.find(location => location.id === id);
        if (pin) window.open(`https://www.google.com/maps/search/?api=1&query=${pin.latitude},${pin.longitude}`, "_blank", "noopener,noreferrer");
      }} onChooseCenter={() => {}} label="Dashboard locations map" caption={`Pin colours show the record type. Shared locations use a multicolour pin. Click a pin to open Google Maps.${center ? " Orange: your current location." : ""}`} />
      <p role="status" className="text-xs text-slate-500">{filtered.length} records · {pins.length} locations{!category && !staffId && missing > 0 ? ` · ${missing} records without saved GPS` : ""}. Locations follow your team access.</p>
      {!pins.length && !error && <p className="text-sm text-slate-500">No saved GPS locations for this selection.</p>}
      {selected && <div className="max-h-60 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
        <a href={`https://www.google.com/maps/search/?api=1&query=${selected.latitude},${selected.longitude}`} target="_blank" rel="noopener noreferrer" className="block p-2 text-sm font-semibold text-indigo-600">Open this location in Google Maps ↗</a>
        {selected.records.map(record => <Link key={record.id} href={record.href} className="flex items-center justify-between gap-3 rounded-lg p-2 text-sm hover:bg-slate-50"><span className="font-medium text-slate-900">{record.name}</span><span className="shrink-0 text-xs font-semibold" style={{ color: LOCATION_CATEGORIES[record.category].color }}>{LOCATION_CATEGORIES[record.category].label} →</span></Link>)}
      </div>}
    </>}
  </section>;
}
