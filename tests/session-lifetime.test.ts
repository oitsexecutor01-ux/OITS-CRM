import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeJwt } from "jose";
import { SESSION_MAX_AGE_SECONDS, signSessionToken, verifySessionToken } from "../src/lib/session-token";

const user = { sub: "staff", email: "staff@example.invalid", name: "Staff", role: "SALES_STAFF" as const };

test("CRM login lasts 12 hours and then expires", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const token = await signSessionToken(user);
  const { iat, exp } = decodeJwt(token);
  assert.equal(SESSION_MAX_AGE_SECONDS, 12 * 60 * 60);
  assert.equal(exp! - iat!, SESSION_MAX_AGE_SECONDS);
  t.mock.timers.tick((SESSION_MAX_AGE_SECONDS - 60) * 1000);
  assert.equal((await verifySessionToken(token))?.sub, "staff");
  t.mock.timers.tick(120 * 1000);
  assert.equal(await verifySessionToken(token), null);
});

test("the split frontend keeps CRM login across tabs, but Platform Admin login in one tab", async t => {
  const storage = () => {
    const items = new Map<string, string>();
    return { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: (key: string) => { items.delete(key); } };
  };
  const local = storage();
  const session = storage();
  let reply = new Response();
  let sent: Request | undefined;
  const globals = { localStorage: local, sessionStorage: session, location: { href: "https://oits-crm.web.app/", origin: "https://oits-crm.web.app" },
    window: { fetch: async (request: Request) => { sent = request; return reply; } } };
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true });
  t.after(() => { for (const [key, value] of Object.entries(previous)) if (value) Object.defineProperty(globalThis, key, value); else Reflect.deleteProperty(globalThis, key); });

  const { readFileSync } = await import("node:fs");
  const { transformSync } = await import("esbuild");
  const source = readFileSync(new URL("../frontend/src/api.ts", import.meta.url), "utf8").replace("import.meta.env.VITE_API_URL", '"https://api.example.invalid"');
  const { code } = transformSync(source, { loader: "ts", format: "esm" });
  const { crmFetch } = await import(`data:text/javascript,${encodeURIComponent(code)}`) as { crmFetch: typeof fetch };
  const call = (path: string, response: Response, method = "GET") => { reply = response; return crmFetch(`https://oits-crm.web.app${path}`, { method }); };

  await call("/api/auth/login", new Response("{}", { headers: { "X-CRM-Session": "crm-token" } }), "POST");
  await call("/api/platform-admin/login", new Response("{}", { headers: { "X-CRM-Session": "admin-token" } }), "POST");
  assert.equal(local.getItem("oits-crm-api-session"), "crm-token");
  assert.equal(session.getItem("oits-crm-api-session"), null);
  assert.equal(session.getItem("oits-platform-api-session"), "admin-token");
  assert.equal(local.getItem("oits-platform-api-session"), null);

  await call("/api/auth/me", new Response("{}", { status: 503 }));
  assert.equal(sent?.headers.get("authorization"), "Bearer crm-token");
  assert.equal(local.getItem("oits-crm-api-session"), "crm-token", "a server error must not sign the user out");
  await call("/api/auth/logout", new Response("{}"), "POST");
  assert.equal(local.getItem("oits-crm-api-session"), null);
});
