import { z } from "zod";

export const locationSchema = z.object({
  address: z.string().trim().min(3, "Enter the full address").max(1000),
  city: z.string().trim().min(1, "City is required").max(100),
  state: z.string().trim().max(100).default(""),
  postalCode: z.string().trim().max(20).default(""),
  country: z.string().trim().min(1, "Country is required").max(100),
  latitude: z.number().finite().min(-90).max(90).nullable().default(null),
  longitude: z.number().finite().min(-180).max(180).nullable().default(null),
});
export type ClientLocation = z.infer<typeof locationSchema>;
export type Coordinates = { latitude: number; longitude: number };
export type LocationCompany = {
  address?: string | null; city?: string | null; state?: string | null;
  postalCode?: string | null; country?: string | null;
  latitude?: number | null; longitude?: number | null;
};
export function hasCoordinates(value: LocationCompany): value is LocationCompany & Coordinates {
  return typeof value.latitude === "number" && Number.isFinite(value.latitude) && Math.abs(value.latitude) <= 90
    && typeof value.longitude === "number" && Number.isFinite(value.longitude) && Math.abs(value.longitude) <= 180;
}
export function distanceKm(a: Coordinates, b: Coordinates) {
  const radians = (n: number) => n * Math.PI / 180;
  const h = Math.sin(radians(b.latitude - a.latitude) / 2) ** 2
    + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude))
    * Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}
export function getCurrentCoordinates(): Promise<Coordinates> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error("Location is unavailable. Enter coordinates manually."));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
      (error) => reject(new Error(error.code === 1
        ? "Location permission denied. Allow location in your browser or enter coordinates manually."
        : "Unable to get location. Retry outdoors or enter coordinates manually.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}
