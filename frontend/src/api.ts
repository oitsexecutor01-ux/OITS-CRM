// Only relative CRM API requests are redirected. Third-party requests never receive the session.
const backend = new URL(import.meta.env.VITE_API_URL).origin;
const originalFetch = window.fetch.bind(window);
const sessionKeys = { crm: "oits-crm-api-session", platform: "oits-platform-api-session" };
const sessions: Partial<Record<keyof typeof sessionKeys, string>> = {};
// CRM login survives closed tabs and app restarts until the token expires; Platform Admin ends with the tab.
const storageFor = (kind: keyof typeof sessionKeys) => kind === "crm" ? localStorage : sessionStorage;
function getSession(kind: keyof typeof sessionKeys) {
  try { return storageFor(kind).getItem(sessionKeys[kind]) || undefined; } catch { return sessions[kind]; }
}
function saveSession(kind: keyof typeof sessionKeys, token: string | undefined) {
  sessions[kind] = token;
  try { if (token) storageFor(kind).setItem(sessionKeys[kind], token); else storageFor(kind).removeItem(sessionKeys[kind]); } catch { /* In-memory session when storage is blocked. */ }
}
export async function crmFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const initial = input instanceof Request ? input.url : String(input);
  const url = new URL(initial, location.href);
  if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return originalFetch(input, init);
  const kind = url.pathname.startsWith("/api/platform-admin/") ? "platform" : "crm";
  const token = getSession(kind);
  const request = new Request(input, init);
  const headers = new Headers(request.headers);
  headers.set("X-CRM-Client", "firebase");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const isLogout = url.pathname === "/api/auth/logout" || url.pathname === "/api/platform-admin/logout";
  try {
    const response = await originalFetch(new Request(new URL(url.pathname + url.search, backend), {
      method: request.method, headers, body: request.body ? await request.blob() : undefined,
      signal: request.signal, credentials: "omit", cache: "no-store", redirect: "error",
    }));
    const newToken = response.headers.get("X-CRM-Session");
    if (response.ok && newToken) saveSession(kind, newToken);
    if (response.status === 401 && token && getSession(kind) === token) saveSession(kind, undefined);
    return response;
  } finally { if (isLogout) saveSession(kind, undefined); }
}
export function installApiTransport() { window.fetch = crmFetch; }
