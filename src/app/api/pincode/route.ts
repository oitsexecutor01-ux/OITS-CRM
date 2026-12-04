import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { isIndianPin, parsePinLocation, type PinLocation } from "@/lib/pincode";

const cache = new Map<string, { expires: number; location: PinLocation }>();
export async function GET(request: Request) {
  const { errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  const pin = new URL(request.url).searchParams.get("pin")?.trim() || "";
  if (!isIndianPin(pin)) return NextResponse.json({ error: "Enter a valid 6-digit Indian PIN code." }, { status: 400 });
  const cached = cache.get(pin);
  if (cached && cached.expires > Date.now()) return NextResponse.json({ location: cached.location });
  try {
    const response = await fetch(`https://api.postalpincode.in/pincode/${pin}`, {
      headers: { Accept: "application/json" }, signal: AbortSignal.timeout(8000), cache: "no-store",
    });
    if (!response.ok) throw new Error("PIN lookup unavailable");
    const location = parsePinLocation(await response.json());
    if (!location) return NextResponse.json({ error: "No single city/district found for this PIN. Enter city and state manually." }, { status: 404 });
    if (cache.size >= 500) cache.delete(cache.keys().next().value!);
    cache.set(pin, { expires: Date.now() + 24 * 60 * 60 * 1000, location });
    return NextResponse.json({ location });
  } catch {
    return NextResponse.json({ error: "PIN lookup is temporarily unavailable. You can enter city and state manually." }, { status: 502 });
  }
}
