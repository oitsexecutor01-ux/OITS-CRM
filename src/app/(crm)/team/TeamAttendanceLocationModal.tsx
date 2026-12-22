"use client";

import { useState } from "react";
import { MapPin } from "lucide-react";
import { Modal } from "@/components/Modal";
import type { OfficeGeofence } from "@/lib/attendance";

const RADIUS_PRESETS = [50, 100, 200, 500] as const;

type Mode = "restricted" | "field";

function captureLocation(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext) return reject(new Error("Location requires HTTPS. Open the secure CRM address and retry."));
    if (!navigator.geolocation) return reject(new Error("Location is unavailable in this browser."));
    navigator.geolocation.getCurrentPosition(resolve, (error) => {
      reject(new Error(error.code === 1
        ? "Location permission denied. Allow location in browser settings and retry."
        : error.code === 3
          ? "Location request timed out. Check GPS settings and retry."
          : "Unable to find your location. Enable device location and retry."));
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  });
}

export function TeamAttendanceLocationModal({
  member,
  geofence,
  onClose,
  onSaved,
}: {
  member: { id: string; name: string };
  geofence: OfficeGeofence | null;
  onClose: () => void;
  onSaved: (next: OfficeGeofence) => void;
}) {
  const existingCustom = geofence?.userLocations?.[member.id];
  const isField = !!geofence?.exemptUserIds?.includes(member.id);
  const initialRadius = existingCustom?.radiusMeters ?? geofence?.radiusMeters ?? 50;
  const isPreset = RADIUS_PRESETS.includes(initialRadius as (typeof RADIUS_PRESETS)[number]);

  const [mode, setMode] = useState<Mode>(isField ? "field" : "restricted");
  const [latitude, setLatitude] = useState(
    existingCustom ? String(existingCustom.latitude) : geofence?.latitude ? String(geofence.latitude) : ""
  );
  const [longitude, setLongitude] = useState(
    existingCustom ? String(existingCustom.longitude) : geofence?.longitude ? String(geofence.longitude) : ""
  );
  const [radiusMode, setRadiusMode] = useState<string>(isPreset ? String(initialRadius) : "custom");
  const [customRadius, setCustomRadius] = useState(String(initialRadius));
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const fillCurrentLocation = async () => {
    setLocating(true);
    setError("");
    try {
      const position = await captureLocation();
      setLatitude(position.coords.latitude.toFixed(6));
      setLongitude(position.coords.longitude.toFixed(6));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to capture location.");
    } finally {
      setLocating(false);
    }
  };

  const save = async () => {
    setError("");
    const base: OfficeGeofence = geofence ?? {
      enabled: false,
      latitude: 0,
      longitude: 0,
      radiusMeters: 50,
      exemptUserIds: [],
      userLocations: {},
    };

    const nextExempt = base.exemptUserIds.filter((id) => id !== member.id);
    const nextUserLocations = { ...base.userLocations };

    if (mode === "field") {
      nextExempt.push(member.id);
      delete nextUserLocations[member.id];
    } else {
      const lat = Number(latitude);
      const lng = Number(longitude);
      const radiusMeters = radiusMode === "custom" ? Math.round(Number(customRadius)) : Number(radiusMode);
      if (latitude.trim() === "" || longitude.trim() === "" || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        setError("Enter valid latitude and longitude coordinates.");
        return;
      }
      if (!Number.isFinite(radiusMeters) || radiusMeters < 10 || radiusMeters > 50000) {
        setError("Enter a valid radius between 10 and 50,000 meters.");
        return;
      }
      nextUserLocations[member.id] = { latitude: lat, longitude: lng, radiusMeters };
    }

    setSaving(true);
    try {
      const payload: OfficeGeofence = {
        ...base,
        exemptUserIds: nextExempt,
        userLocations: nextUserLocations,
      };
      const res = await fetch("/api/attendance/geofence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to save attendance location.");
      onSaved(json.geofence);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save attendance location.");
    } finally {
      setSaving(false);
    }
  };

  const inputClass = "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";

  return (
    <Modal open onClose={() => { if (!saving) onClose(); }} title="Attendance location" subtitle={member.name}>
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => { setMode("restricted"); setError(""); }}
            className={`rounded-xl border px-3 py-3 text-left text-sm transition ${
              mode === "restricted"
                ? "border-primary bg-primary/10 font-semibold text-foreground"
                : "border-border bg-card text-muted-foreground hover:bg-muted/40"
            }`}
          >
            <div>Restricted attendance</div>
            <div className="mt-0.5 text-xs font-normal opacity-80">Check in inside set location</div>
          </button>
          <button
            type="button"
            onClick={() => { setMode("field"); setError(""); }}
            className={`rounded-xl border px-3 py-3 text-left text-sm transition ${
              mode === "field"
                ? "border-emerald-500 bg-emerald-500/10 font-semibold text-emerald-700"
                : "border-border bg-card text-muted-foreground hover:bg-muted/40"
            }`}
          >
            <div>Field work</div>
            <div className="mt-0.5 text-xs font-normal opacity-80">Check in from anywhere</div>
          </button>
        </div>

        {mode === "restricted" && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                Latitude
                <input
                  type="number"
                  step="any"
                  value={latitude}
                  onChange={(e) => setLatitude(e.target.value)}
                  placeholder="e.g. 13.082700"
                  className={inputClass}
                />
              </label>
              <label className="grid gap-1 text-xs font-medium text-muted-foreground">
                Longitude
                <input
                  type="number"
                  step="any"
                  value={longitude}
                  onChange={(e) => setLongitude(e.target.value)}
                  placeholder="e.g. 80.270700"
                  className={inputClass}
                />
              </label>
            </div>

            <button
              type="button"
              disabled={locating || saving}
              onClick={() => void fillCurrentLocation()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs font-semibold hover:bg-muted disabled:opacity-50"
            >
              <MapPin className="h-3.5 w-3.5" />
              {locating ? "Getting location…" : "Use my current location"}
            </button>

            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Allowed radius (meters)</p>
              <div className="flex flex-wrap items-center gap-2">
                {RADIUS_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setRadiusMode(String(preset));
                      setCustomRadius(String(preset));
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      radiusMode === String(preset)
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background hover:bg-muted/40"
                    }`}
                  >
                    {preset}m
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setRadiusMode("custom")}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    radiusMode === "custom"
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-background hover:bg-muted/40"
                  }`}
                >
                  Custom
                </button>
                {radiusMode === "custom" && (
                  <input
                    type="number"
                    min={10}
                    max={50000}
                    value={customRadius}
                    onChange={(e) => setCustomRadius(e.target.value)}
                    placeholder="Meters"
                    aria-label="Custom radius in meters"
                    className="w-28 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs"
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {error && <p role="alert" className="text-xs font-medium text-rose-600">{error}</p>}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="rounded-lg border border-border px-4 py-2 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || locating}
            onClick={() => void save()}
            className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save location"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
