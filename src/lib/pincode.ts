import { INDIA_STATES } from "./india-locations";

export const isIndianPin = (value: string) => /^[1-9]\d{5}$/.test(value);
export type PinLocation = { city: string; state: string; country: "India" };

export function parsePinLocation(payload: unknown): PinLocation | null {
  const records = Array.isArray(payload) ? payload : [payload];
  const locations = new Map<string, PinLocation>();
  for (const record of records) {
    if (!record || typeof record !== "object" || record.Status !== "Success" || !Array.isArray(record.PostOffice)) continue;
    for (const office of record.PostOffice) {
      if (!office || typeof office.District !== "string" || typeof office.State !== "string" || typeof office.Country !== "string" || office.Country.toLowerCase() !== "india") continue;
      const city = office.District.trim();
      const state = INDIA_STATES.find(state => state.toLowerCase() === office.State.trim().toLowerCase());
      if (city && state) locations.set(`${city.toLowerCase()}:${state}`, { city, state, country: "India" });
    }
  }
  // A PIN can cover many post offices. Do not guess if districts disagree.
  return locations.size === 1 ? [...locations.values()][0] : null;
}
