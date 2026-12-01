import type { UserRole } from "@prisma/client";
import { distanceKm, hasCoordinates, type Coordinates, type LocationCompany } from "./location";
export type MapStaff = { id: string; name: string; role: UserRole };
export type MapLocation = LocationCompany & {
  id: string; name: string; industry: string | null;
  locationUpdatedAt: string | null; locationUpdatedBy: MapStaff | null;
  assignedStaff: MapStaff | null; client: { id: string; clientCode: string; status: string } | null;
};
export type MapFilters = { search: string; industry: string; state: string; city: string; staffId: string; source: string; gps: string; radius: string; center: Coordinates | null };
export function filterMapLocations(locations: MapLocation[], filters: MapFilters) {
  const matches = (value: string | null | undefined, filter: string) => !filter || (value || "").toLowerCase().includes(filter.trim().toLowerCase());
  return locations.map((location) => ({ ...location, distance: filters.center && hasCoordinates(location) ? distanceKm(filters.center, location) : null }))
    .filter((location) => {
      if (!matches([location.name, location.address, location.city, location.client?.clientCode].filter(Boolean).join(" "), filters.search)) return false;
      if (!matches(location.industry, filters.industry)) return false;
      if (filters.state && location.state?.trim().toLowerCase() !== filters.state.trim().toLowerCase()) return false;
      if (filters.city && location.city?.trim().toLowerCase() !== filters.city.trim().toLowerCase()) return false;
      if (filters.staffId && location.locationUpdatedBy?.id !== filters.staffId) return false;
      if (filters.source === "admin" && location.locationUpdatedBy?.role !== "FOUNDER_ADMIN") return false;
      if (filters.source === "staff" && (!location.locationUpdatedBy || location.locationUpdatedBy.role === "FOUNDER_ADMIN")) return false;
      if (filters.source === "unknown" && location.locationUpdatedBy) return false;
      if (filters.gps === "saved" && !hasCoordinates(location)) return false;
      if (filters.gps === "missing" && hasCoordinates(location)) return false;
      return !filters.radius || !filters.center || (location.distance !== null && location.distance <= Number(filters.radius));
    }).sort((a, b) => filters.radius && filters.center ? (a.distance ?? Infinity) - (b.distance ?? Infinity) : a.name.localeCompare(b.name));
}
