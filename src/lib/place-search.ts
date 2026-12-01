import { z } from "zod";

export interface PlaceResult { id: string; label: string; latitude: number; longitude: number }
const featureSchema = z.object({
  geometry: z.object({ coordinates: z.tuple([z.number().finite().min(-180).max(180), z.number().finite().min(-90).max(90)]) }),
  properties: z.object({ name: z.string().optional(), street: z.string().optional(), district: z.string().optional(), city: z.string().optional(), county: z.string().optional(), state: z.string().optional(), country: z.string().optional(), postcode: z.string().optional() }),
});
export function parsePlaceResults(payload: unknown): PlaceResult[] {
  const collection = z.object({ features: z.array(z.unknown()) }).parse(payload);
  const places: PlaceResult[] = [];
  for (const item of collection.features) {
    const parsed = featureSchema.safeParse(item);
    if (!parsed.success) continue;
    const { geometry: { coordinates: [longitude, latitude] }, properties: p } = parsed.data;
    const label = [...new Set([p.name, p.street, p.district, p.city, p.county, p.state, p.postcode, p.country].filter(Boolean))].join(", ");
    if (label && !places.some((place) => place.label === label && place.latitude === latitude && place.longitude === longitude)) {
      places.push({ id: `${latitude},${longitude}:${label}`, label, latitude, longitude });
    }
  }
  return places.slice(0, 6);
}
