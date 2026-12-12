"use client";

import { useEffect, useRef, useState } from "react";
import { isIndianPin } from "@/lib/pincode";
import { INDIA_CITIES, INDIA_STATES } from "@/lib/india-locations";
import { getCurrentCoordinates, hasCoordinates, type LocationCompany } from "@/lib/location";

export type LocationDraft = { address: string; city: string; state: string; postalCode: string; country: string; latitude: string; longitude: string };
export const emptyLocation: LocationDraft = { address: "", city: "", state: "", postalCode: "", country: "India", latitude: "", longitude: "" };
export function locationDraft(company: LocationCompany): LocationDraft {
  return Object.fromEntries(Object.entries(emptyLocation).map(([key, fallback]) => [key, company[key as keyof LocationCompany] == null ? fallback : String(company[key as keyof LocationCompany])])) as LocationDraft;
}
export function LocationMap({ company, name }: { company: LocationCompany; name: string }) {
  if (!hasCoordinates(company)) return <p className="text-sm text-slate-500">Location has not been saved yet.</p>;
  const { latitude: lat, longitude: lng } = company;
  const googleMapsUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  const address = [company.address, company.city, company.state, company.postalCode, company.country].filter(Boolean).join(", ");
  const bbox = [Math.max(-180, lng - .015), Math.max(-90, lat - .01), Math.min(180, lng + .015), Math.min(90, lat + .01)].join(",");
  return <div className="space-y-3">
    <a href={googleMapsUrl} target="_blank" rel="noopener noreferrer" className="block text-sm text-indigo-600 hover:underline">{address || `${name} location`} ↗</a>
    <a href={googleMapsUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${name} location in Google Maps`} className="relative block overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-indigo-600">
      <iframe title={`${name} location map`} tabIndex={-1} aria-hidden="true" className="pointer-events-none h-64 w-full rounded-xl border border-slate-200" loading="lazy" referrerPolicy="no-referrer" src={`https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${lat},${lng}`} />
      <span aria-hidden="true" className="absolute bottom-3 right-3 rounded-lg bg-white px-3 py-2 text-xs font-semibold text-indigo-600 shadow-sm">Open in Google Maps ↗</span>
    </a>
    <div className="flex flex-wrap justify-between gap-2 text-xs"><span className="text-slate-500">{lat.toFixed(6)}, {lng.toFixed(6)}</span><a className="font-semibold text-indigo-600 hover:underline" href={googleMapsUrl} target="_blank" rel="noopener noreferrer">Open in Google Maps ↗</a></div>
  </div>;
}
export function LocationFields({ value, onChange }: { value: LocationDraft; onChange: (value: LocationDraft) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [enterCustomCity, setEnterCustomCity] = useState(false);
  const [pinStatus, setPinStatus] = useState({ pin: "", text: "" });
  const pinEdited = useRef(false);
  const latest = useRef({ value, onChange });
  useEffect(() => { latest.current = { value, onChange }; }, [value, onChange]);
  const isIndia = value.country.trim().toLowerCase() === "india";
  const pin = value.postalCode.trim();
  useEffect(() => {
    if (!isIndia || !isIndianPin(pin)) return;
    const controller = new AbortController();
    const original = latest.current.value;
    // Existing profiles and complete scanned addresses keep their saved city/state.
    if (!pinEdited.current && original.city && original.state) return;
    const timer = setTimeout(async () => {
      setPinStatus({ pin, text: "Finding city and state…" });
      try {
        const response = await fetch(`/api/pincode?pin=${pin}`, { signal: controller.signal });
        const json = await response.json();
        if (!response.ok) throw new Error(json.error || "PIN lookup unavailable. Enter city and state manually.");
        if (controller.signal.aborted) return;
        const current = latest.current;
        if (current.value.postalCode.trim() !== pin || current.value.country.trim().toLowerCase() !== "india") return;
        // Preserve edits made while the lookup was pending and all unrelated fields.
        if (current.value.city !== original.city || current.value.state !== original.state) {
          setPinStatus({ pin, text: "Your city/state edits were kept. Confirm they match this PIN." });
          return;
        }
        current.onChange({ ...current.value, city: json.location.city, state: json.location.state });
        setEnterCustomCity(false);
        setPinStatus({ pin, text: "City/district and state filled from PIN. Confirm your city or town below." });
      } catch (error) {
        if (!controller.signal.aborted) setPinStatus({ pin, text: error instanceof Error ? error.message : "PIN lookup unavailable. Enter city and state manually." });
      }
    }, 400);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [pin, isIndia]);
  const cities = INDIA_CITIES[value.state] || [];
  const customCity = enterCustomCity || (value.city !== "" && !cities.includes(value.city));
  const fieldClass = "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-normal";
  const locate = async () => {
    setBusy(true); setMessage("");
    try {
      const point = await getCurrentCoordinates();
      onChange({ ...value, latitude: String(point.latitude), longitude: String(point.longitude) });
      setMessage("Current GPS location set. Confirm this is the client's location and fill in the address below.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Location unavailable."); }
    finally { setBusy(false); }
  };
  const point = { ...value, latitude: value.latitude === "" ? null : Number(value.latitude), longitude: value.longitude === "" ? null : Number(value.longitude) };
  return <div className="space-y-4">
    <div className="rounded-xl bg-indigo-50 p-3 text-xs text-indigo-800"><p>Capture GPS while at the client premises, or enter the client coordinates manually.</p><button type="button" disabled={busy} onClick={locate} className="mt-2 rounded-lg bg-indigo-600 px-3 py-2 font-semibold text-white disabled:opacity-50">{busy ? "Getting location…" : "Set Current Location"}</button><p role="status" className="mt-2">{message}</p></div>
    <div className="grid grid-cols-2 gap-3">
      <label className="col-span-2 text-xs font-semibold text-slate-700">Full address *<input required value={value.address} onChange={(e) => onChange({ ...value, address: e.target.value })} className={fieldClass} /></label>
      <label className="col-span-2 text-xs font-semibold text-slate-700">{isIndia ? "PIN code" : "Postal code"}
        <input value={value.postalCode} inputMode={isIndia ? "numeric" : "text"} autoComplete="postal-code" maxLength={isIndia ? 6 : 20} placeholder={isIndia ? "Enter 6-digit PIN to fill city and state" : "Postal code"} onChange={e => { pinEdited.current = true; onChange({ ...value, postalCode: isIndia ? e.target.value.replace(/\D/g, "").slice(0, 6) : e.target.value }); }} className={fieldClass} />
        {isIndia && pinStatus.pin === pin && <p role="status" className="mt-1 text-xs font-normal text-slate-500">{pinStatus.text}</p>}
      </label>
      <label className="text-xs font-semibold text-slate-700">State / Union territory{isIndia ? " *" : ""}
        {isIndia ? <select required value={value.state} onChange={(e) => { onChange({ ...value, state: e.target.value, city: "" }); setEnterCustomCity(false); }} className={fieldClass}>
          <option value="">Select state</option>
          {value.state && !INDIA_STATES.includes(value.state) && <option value={value.state}>{value.state} (saved)</option>}
          {INDIA_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
        </select> : <input value={value.state} onChange={(e) => onChange({ ...value, state: e.target.value })} className={fieldClass} />}
      </label>
      <div className="text-xs font-semibold text-slate-700">
        {isIndia ? <><label>City *<select required disabled={!value.state} value={customCity ? "__other__" : value.city} onChange={(e) => { const custom = e.target.value === "__other__"; setEnterCustomCity(custom); onChange({ ...value, city: custom ? "" : e.target.value }); }} className={fieldClass}>
          <option value="">{value.state ? "Select city" : "Select a state first"}</option>
          {cities.map((city) => <option key={city} value={city}>{city}</option>)}
          <option value="__other__">Other city / town</option>
        </select></label>
        {customCity && <label className="mt-2 block">City / town name *<input required value={value.city} onChange={(e) => onChange({ ...value, city: e.target.value })} placeholder="Enter city or town" className={fieldClass} /></label>}</> : <label>City *<input required value={value.city} onChange={(e) => onChange({ ...value, city: e.target.value })} className={fieldClass} /></label>}
      </div>
      {([['country', 'Country', true], ['latitude', 'Latitude', false], ['longitude', 'Longitude', false]] as const).map(([key, label, required]) => <label key={key} className="text-xs font-semibold text-slate-700">{label}{required ? ' *' : ''}<input required={required} type={key === 'latitude' || key === 'longitude' ? 'number' : 'text'} step="any" min={key === 'latitude' ? -90 : key === 'longitude' ? -180 : undefined} max={key === 'latitude' ? 90 : key === 'longitude' ? 180 : undefined} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} className={fieldClass} /></label>)}
    </div>
    {hasCoordinates(point) && <LocationMap company={point} name="Client preview" />}
  </div>;
}
