"use client";

import { useState } from "react";
import Link from "next/link";
import { MapPin } from "lucide-react";
import { LocationMap } from "@/components/ClientLocation";
import { hasCoordinates, type LocationCompany } from "@/lib/location";

export function RecordLocations({ title, records, loading = false }: {
  title: string;
  records: { id: string; name: string; location: LocationCompany; href?: string }[];
  loading?: boolean;
}) {
  const [selectedId, setSelectedId] = useState("");
  const mapped = records.filter(record => hasCoordinates(record.location));
  const selected = mapped.find(record => record.id === selectedId) || mapped[0];

  return <section aria-label={`${title} locations`} className="rounded-2xl border border-slate-200 bg-white p-4">
    <div className={selected && !loading ? "grid gap-4 md:grid-cols-3" : ""}>
      <div className="space-y-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900"><MapPin className="h-4 w-4 text-indigo-600" />{title} locations{!loading && ` (${mapped.length})`}</h2>
        {loading ? <p role="status" className="text-sm text-slate-500">Loading locations…</p> : selected ? <>
          <select aria-label={`${title} record to show on map`} value={selected.id} onChange={event => setSelectedId(event.target.value)} className="w-full rounded-xl border border-slate-200 bg-white p-2 text-sm text-slate-700">
            {mapped.map(record => <option key={record.id} value={record.id}>{record.name}</option>)}
          </select>
          {selected.href && <Link href={selected.href} className="block text-xs font-semibold text-indigo-600">Open record →</Link>}
          <p className="text-xs text-slate-500">Locations from the current filtered list only.</p>
        </> : <p className="text-sm text-slate-500">No saved GPS locations in this list.</p>}
        {!loading && records.length > mapped.length && <p className="text-xs text-slate-500">{records.length - mapped.length} records without saved GPS coordinates.</p>}
      </div>
      {!loading && selected && <div className="min-w-0 md:col-span-2"><LocationMap company={selected.location} name={selected.name} /></div>}
    </div>
  </section>;
}
