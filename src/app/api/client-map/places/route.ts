import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { handleApiError, ApiError } from "@/lib/api-helpers";
import { parsePlaceResults, type PlaceResult } from "@/lib/place-search";

// Explicit searches only; cache queries and limit outbound traffic per server process.
const cache = new Map<string, { expires: number; places: PlaceResult[] }>();
let nextRequestAt = 0;
export async function GET(request: Request) {
  const { errorResponse } = await requireAuth("users:manage");
  if (errorResponse) return errorResponse;
  try {
    const query = z.string().trim().min(3, "Enter at least 3 characters").max(180).parse(new URL(request.url).searchParams.get("q"));
    const key = query.toLowerCase();
    const cached = cache.get(key);
    if (cached && cached.expires > Date.now()) return NextResponse.json({ places: cached.places });
    if (Date.now() < nextRequestAt) return NextResponse.json({ error: "Please wait a moment before searching again." }, { status: 429, headers: { "Retry-After": "1" } });
    nextRequestAt = Date.now() + 1000;
    const url = new URL(process.env.PHOTON_SEARCH_URL || "https://photon.komoot.io/api/");
    url.searchParams.set("q", query); url.searchParams.set("limit", "6"); url.searchParams.set("lang", "en");
    const response = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "OITS-CRM/1.0 (admin map place search)" }, signal: AbortSignal.timeout(10000), cache: "no-store" });
    if (!response.ok) throw new ApiError("Place search is temporarily unavailable. Try another search or select a point on the map.", 502);
    const places = parsePlaceResults(await response.json());
    if (cache.size >= 200) cache.delete(cache.keys().next().value!);
    cache.set(key, { expires: Date.now() + 24 * 60 * 60 * 1000, places });
    return NextResponse.json({ places });
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof ApiError) return handleApiError(error);
    return NextResponse.json({ error: "Place search is unavailable. Use current location or click a point on the map." }, { status: 502 });
  }
}
