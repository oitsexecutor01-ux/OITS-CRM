import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { allowedFrontend, frontendBearer, frontendCorsHeaders, isSplitFrontend } from "@/lib/split-hosting";
import { verifySessionToken, SESSION_COOKIE_NAME } from "@/lib/session-token";

const PUBLIC_PATHS = ["/platform-admin", "/api/platform-admin", "/signup", "/verify", "/accept-invite", "/api/auth/signup", "/api/auth/verify", "/api/auth/accept-invite", "/login", "/api/auth/login", "/api/health", "/api/webhooks"];
const PUBLIC_ASSETS = new Set([
  "/ai/robot-assistant.mp4",
  "/production-workers-animation.mp4",
  "/sw.js",
  "/offline.html",
  "/offline.css",
  "/honey-glow.css",
  "/offline.js",
  "/manifest.webmanifest",
  "/pwa/icon-192.png",
  "/pwa/icon-512.png",
  "/pwa/apple-touch-icon.png",
  "/pwa/oits-crm-192.png",
  "/pwa/oits-crm-512.png",
  "/pwa/oits-crm-maskable-512.png",
  "/pwa/oits-crm-apple-touch.png",
  "/branding/oits-crm-logo.png",
]);

async function routeRequest(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith("/_next") ||
    pathname.startsWith("/favicon.ico") ||
    PUBLIC_ASSETS.has(pathname) ||
    PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return NextResponse.next();
  }

  const token = isSplitFrontend(request.headers) ? frontendBearer(request.headers) : request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (!session) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-crm-path", pathname);
  requestHeaders.set("x-crm-method", request.method);
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export async function proxy(request: NextRequest) {
  const origin = request.headers.get("origin");
  const api = request.nextUrl.pathname.startsWith("/api/");
  const crossOrigin = api && Boolean(origin && origin !== request.nextUrl.origin);
  if (!crossOrigin || !origin) return routeRequest(request);
  if (!allowedFrontend(origin)) {
    return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  const cors = frontendCorsHeaders(origin);
  if (request.method === "OPTIONS") return new NextResponse(null, { status: 204, headers: cors });
  if (!isSplitFrontend(request.headers)) return NextResponse.json({ error: "Invalid CRM frontend request." }, { status: 403, headers: cors });
  // The statically hosted frontend uses an explicit bearer, never ambient cross-site cookies.
  const response = await routeRequest(request);
  for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
