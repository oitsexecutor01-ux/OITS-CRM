import { hasCoordinates, type Coordinates, type LocationCompany } from "./location";

export const LOCATION_CATEGORIES = {
  DATA: { label: "Data", color: "#2563eb" },
  LEADS: { label: "Leads", color: "#a855f7" },
  ENQUIRY: { label: "Enquiry", color: "#f59e0b" },
  CLIENTS: { label: "Clients", color: "#10b981" },
} as const;
export type LocationCategory = keyof typeof LOCATION_CATEGORIES;
export type DashboardMapRecord = Coordinates & {
  id: string; name: string; category: LocationCategory; href: string;
  savedBy: { id: string; name: string } | null;
};

export function dashboardMapRecord(category: LocationCategory, id: string, name: string, location: (LocationCompany & { locationUpdatedBy?: { id: string; name: string } | null }) | null, href: string): DashboardMapRecord[] {
  const savedBy = location?.locationUpdatedBy || null;
  return location && hasCoordinates(location) ? [{ id: `${category}:${id}`, name, category, href, latitude: location.latitude, longitude: location.longitude, savedBy }] : [];
}

export function filterDashboardLocations(records: DashboardMapRecord[], category: LocationCategory | "", staffId: string) {
  return records.filter(record => (!category || record.category === category) && (!staffId || record.savedBy?.id === staffId));
}

// Share one pin when multiple records have exactly the same saved coordinates.
// Its colour segments keep every category visible without moving the GPS point.
export function groupDashboardLocations(records: DashboardMapRecord[]) {
  const groups = new Map<string, { id: string; name: string; latitude: number; longitude: number; pinCategories: LocationCategory[]; records: DashboardMapRecord[] }>();
  for (const record of records) {
    const id = `${record.latitude},${record.longitude}`;
    let group = groups.get(id);
    if (!group) {
      group = { id, name: "", latitude: record.latitude, longitude: record.longitude, pinCategories: [], records: [] };
      groups.set(id, group);
    }
    group.records.push(record);
    if (!group.pinCategories.includes(record.category)) group.pinCategories.push(record.category);
    group.name = group.records.map(item => `${item.name} (${LOCATION_CATEGORIES[item.category].label})`).join(" · ");
  }
  return [...groups.values()];
}
