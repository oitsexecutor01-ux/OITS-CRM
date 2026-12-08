import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { GET } from "../src/app/api/health/connection/route";

function serviceWorker(network: (request: Request) => Promise<Response>) {
  const handlers = new Map<string, (event: unknown) => void>();
  const cached: string[] = [];
  const removed: string[] = [];
  const cache = {
    addAll: async (urls: string[]) => { cached.push(...urls); },
    match: async (url: string) => url === "/offline.html"
      ? new Response("offline screen", { headers: { "Content-Type": "text/html" } }) : undefined,
  };
  runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), {
    self: {
      location: { origin: "https://crm.example" },
      addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler),
      skipWaiting: async () => {}, clients: { claim: async () => {} },
    },
    caches: {
      open: async () => cache,
      keys: async () => ["oits-offline-v1", "oits-offline-v2", "unrelated-cache"],
      delete: async (key: string) => { removed.push(key); },
    },
    fetch: network, URL, Response,
  });
  return { handlers, cached, removed };
}

test("offline cache contains only public fallback assets and leaves unrelated caches intact", async () => {
  const sw = serviceWorker(async () => new Response("online"));
  let work: Promise<unknown> | undefined;
  sw.handlers.get("install")!({ waitUntil: (promise: Promise<unknown>) => { work = promise; } });
  await work;
  assert.deepEqual(sw.cached, ["/offline.html", "/honey-glow.css", "/offline.css", "/offline.js", "/branding/oits-crm-logo.png"]);
  sw.handlers.get("activate")!({ waitUntil: (promise: Promise<unknown>) => { work = promise; } });
  await work;
  assert.deepEqual(sw.removed, ["oits-offline-v1"]);
});

test("failed document navigation gets the offline screen; API calls and mutations are untouched", async () => {
  const sw = serviceWorker(async () => { throw new TypeError("Network unavailable"); });
  let response: Promise<Response> | undefined;
  const dispatch = (pathname: string, mode: string, method = "GET"): Promise<Response> | undefined => {
    response = undefined;
    sw.handlers.get("fetch")!({
      request: { url: `https://crm.example${pathname}`, mode, method },
      respondWith: (promise: Promise<Response>) => { response = promise; },
    });
    return response;
  };
  assert.equal(await (await dispatch("/data?folder=123", "navigate"))?.text(), "offline screen");
  assert.equal(dispatch("/api/data", "cors"), undefined);
  assert.equal(dispatch("/api/health/connection", "cors"), undefined);
  assert.equal(dispatch("/api/data", "cors", "POST"), undefined);
  assert.equal(dispatch("/data", "cors"), undefined, "RSC requests must never receive fallback HTML");
});

test("online responses including server errors are preserved instead of being masked as offline", async () => {
  const original = new Response("Server maintenance", { status: 503 });
  const sw = serviceWorker(async () => original);
  let response: Promise<Response> | undefined;
  sw.handlers.get("fetch")!({
    request: { url: "https://crm.example/data", mode: "navigate", method: "GET" },
    respondWith: (promise: Promise<Response>) => { response = promise; },
  });
  assert.equal(await response, original);
});

test("connection probe is a public, uncached response independent of database availability", () => {
  const response = GET();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-OITS-Connection"), "ok");
});

test("connection probe survives the response buffering used during prerendering", async () => {
  const response = GET();
  const buffered = new Response(await response.arrayBuffer(), {
    status: response.status,
    headers: response.headers,
  });
  assert.equal(buffered.status, 200);
  assert.equal(buffered.headers.get("X-OITS-Connection"), "ok");
  assert.equal(buffered.headers.get("Cache-Control"), "no-store");
  assert.equal(await buffered.text(), "");
});
