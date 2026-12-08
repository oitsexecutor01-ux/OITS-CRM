"use client";

import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { hasCoordinates, type Coordinates } from "@/lib/location";
import { LOCATION_CATEGORIES, type LocationCategory } from "@/lib/dashboard-map";
import type { LocationCompany } from "@/lib/location";

interface Props {
  locations: (LocationCompany & { id: string; name: string; pinCategories?: LocationCategory[] })[];
  label?: string;
  caption?: string;
  centerLabel?: string;
  center: Coordinates | null;
  radiusKm: number | null;
  selectedId?: string;
  onSelect: (id: string) => void;
  onChooseCenter: (point: Coordinates) => void;
}
export function AdminLocationMap({ locations, center, radiusKm, selectedId, onSelect, onChooseCenter, label = "Client locations map", caption, centerLabel = "Search centre" }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const api = useRef<typeof Leaflet | null>(null);
  const layers = useRef<Leaflet.LayerGroup | null>(null);
  const markers = useRef(new Map<string, Leaflet.Marker>());
  const handlers = useRef({ onSelect, onChooseCenter });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [tileError, setTileError] = useState(false);
  useEffect(() => { handlers.current = { onSelect, onChooseCenter }; }, [onSelect, onChooseCenter]);
  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | undefined;
    void import("leaflet").then((L) => {
      if (disposed || !container.current) return;
      api.current = L;
      const map = L.map(container.current, { scrollWheelZoom: false }).setView([20.5937, 78.9629], 5);
      mapRef.current = map;
      const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      tiles.on("tileerror", () => { if (!disposed) setTileError(true); });
      tiles.on("tileload", () => { if (!disposed) setTileError(false); });
      layers.current = L.layerGroup().addTo(map);
      map.on("click", (event: Leaflet.LeafletMouseEvent) => handlers.current.onChooseCenter({ latitude: event.latlng.lat, longitude: event.latlng.lng }));
      observer = new ResizeObserver(() => map.invalidateSize());
      observer.observe(container.current);
      setReady(true);
    }).catch(() => { if (!disposed) setError("Unable to load the interactive map. Refresh the page to try again."); });
    return () => { disposed = true; observer?.disconnect(); mapRef.current?.remove(); mapRef.current = null; layers.current = null; };
  }, []);

  // Rebuild only when coordinates/results change, rather than on every form keystroke.
  const pointKey = JSON.stringify(locations.filter(hasCoordinates).map((location) => [location.id, location.name, location.latitude, location.longitude, location.pinCategories || []]));
  const centerKey = center ? `${center.latitude},${center.longitude}` : "";
  useEffect(() => {
    const L = api.current, map = mapRef.current, group = layers.current;
    if (!ready || !L || !map || !group) return;
    group.clearLayers(); markers.current.clear();
    const points = JSON.parse(pointKey) as [string, string, number, number, LocationCategory[]][];
    const bounds = L.latLngBounds([]);
    for (const [id, name, latitude, longitude, categories] of points) {
      const colors = categories.map(category => LOCATION_CATEGORIES[category].color);
      const background = colors.length > 1
        ? `conic-gradient(${colors.map((color, index) => `${color} ${index * 100 / colors.length}% ${(index + 1) * 100 / colors.length}%`).join(",")})`
        : colors[0] || "#4f46e5";
      const marker = L.marker([latitude, longitude], {
        title: name, alt: name, bubblingMouseEvents: false,
        icon: L.divIcon({ className: "crm-map-pin", html: `<span style="display:block;width:20px;height:20px;border:3px solid white;border-radius:50%;background:${background};box-shadow:0 1px 5px #334155"></span>`, iconSize: [20, 20], iconAnchor: [10, 10] }),
      }).addTo(group);
      const label = document.createElement("span"); label.textContent = name;
      marker.bindTooltip(label);
      marker.on("click", () => handlers.current.onSelect(id));
      markers.current.set(id, marker); bounds.extend(marker.getLatLng());
    }
    if (centerKey) {
      const [latitude, longitude] = centerKey.split(",").map(Number);
      const searchPoint = L.latLng(latitude, longitude);
      const label = document.createElement("span"); label.textContent = centerLabel;
      L.circleMarker(searchPoint, { radius: 8, color: "#ffffff", weight: 3, fillColor: "#ea580c", fillOpacity: 1, bubblingMouseEvents: false }).bindTooltip(label).addTo(group);
      if (radiusKm) {
        const circle = L.circle(searchPoint, { radius: radiusKm * 1000, color: "#ea580c", weight: 2, fillColor: "#fed7aa", fillOpacity: .12, interactive: false }).addTo(group);
        map.fitBounds(circle.getBounds(), { padding: [25, 25], maxZoom: 14, animate: false });
      } else map.setView(searchPoint, 12, { animate: false });
    } else if (bounds.isValid()) map.fitBounds(bounds, { padding: [35, 35], maxZoom: 13, animate: false });
    else map.setView([20.5937, 78.9629], 5, { animate: false });
  }, [ready, pointKey, centerKey, radiusKm, centerLabel]);

  useEffect(() => {
    if (!ready) return;
    for (const [id, marker] of markers.current) {
      marker.setZIndexOffset(id === selectedId ? 1000 : 0);
      if (id === selectedId) { marker.openTooltip(); mapRef.current?.panInside(marker.getLatLng(), { padding: [25, 25], animate: false }); }
      else marker.closeTooltip();
    }
  }, [ready, selectedId, pointKey, centerKey, radiusKm]);
  return <div className="space-y-2">
    <div ref={container} role="region" aria-label={label} className="relative z-0 h-[420px] w-full rounded-xl border border-slate-200 bg-slate-100 sm:h-[500px]" />
    {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
    {tileError && <p role="status" className="text-xs text-amber-700">Some map tiles could not load. Check your internet connection; the client list is still available.</p>}
    <p className="text-xs text-slate-500">{caption || "Purple pins: matching CRM records · Orange: search centre and radius. Click anywhere on the map to search around that point."}</p>
  </div>;
}
