/** Cross-origin API access is limited to the explicitly configured CRM frontend. */
export const SESSION_HEADER = "X-CRM-Session";
export const CLIENT_HEADER = "X-CRM-Client";

export function allowedFrontend(origin: string | null) {
  if (!origin) return false;
  return (process.env.CRM_FRONTEND_ORIGINS || "").split(",").map(value => value.trim()).includes(origin);
}

export function isSplitFrontend(headers: Headers) {
  return allowedFrontend(headers.get("origin")) && headers.get(CLIENT_HEADER) === "firebase";
}

export function frontendBearer(headers: Headers) {
  if (!isSplitFrontend(headers)) return undefined;
  return /^Bearer (\S+)$/.exec(headers.get("authorization") || "")?.[1];
}

export function permittedMutationOrigin(request: Request, login = false) {
  const origin = request.headers.get("origin");
  if (!origin || origin === new URL(request.url).origin) return request.headers.get("sec-fetch-site") !== "cross-site";
  return isSplitFrontend(request.headers) && (login || Boolean(frontendBearer(request.headers)));
}

export function attachFrontendSession(response: Response, request: Request, token: string | null | undefined) {
  if (token && isSplitFrontend(request.headers)) {
    response.headers.set(SESSION_HEADER, token);
    response.headers.set("Cache-Control", "private, no-store");
  }
}

export function frontendCorsHeaders(origin: string) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type, X-CRM-Client",
    "Access-Control-Expose-Headers": "X-CRM-Session, X-OITS-Connection, Content-Disposition, Retry-After",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}
