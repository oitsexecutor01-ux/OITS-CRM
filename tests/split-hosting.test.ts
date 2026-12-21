import "./helpers/next-request-context";
import { test } from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";
import { signSessionToken, SESSION_COOKIE_NAME } from "../src/lib/session-token";
import { attachFrontendSession, frontendBearer, permittedMutationOrigin } from "../src/lib/split-hosting";
const frontend = "https://oits-crm.web.app";
const api = "https://crm-backend.example.com/api/tasks";

test("Firebase SPA preflight and bearer authenticated routes have origin-scoped CORS", async t => {
  t.mock.method(process, "emitWarning", () => {});
  const previous = process.env.CRM_FRONTEND_ORIGINS;
  process.env.CRM_FRONTEND_ORIGINS = frontend;
  t.after(() => { if (previous === undefined) delete process.env.CRM_FRONTEND_ORIGINS; else process.env.CRM_FRONTEND_ORIGINS = previous; });
  const preflight = await proxy(new NextRequest(api, { method: "OPTIONS", headers: { origin: frontend, "access-control-request-method": "POST" } }));
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), frontend);
  assert.match(preflight.headers.get("access-control-allow-headers")!, /Authorization/);
  assert.equal(preflight.headers.get("access-control-allow-credentials"), null);
  const token = await signSessionToken({ sub: "staff", email: "staff@example.com", name: "Staff", role: "SALES_STAFF" });
  const splitHeaders = { origin: frontend, "X-CRM-Client": "firebase" };
  const signed = await proxy(new NextRequest(api, { headers: { ...splitHeaders, authorization: `Bearer ${token}` } }));
  assert.equal(signed.status, 200);
  assert.equal(signed.headers.get("access-control-allow-origin"), frontend);
  assert.equal(signed.headers.get("x-middleware-request-x-crm-path"), "/api/tasks");
  for (const headers of [{ ...splitHeaders, cookie: `${SESSION_COOKIE_NAME}=${token}` }, { ...splitHeaders, authorization: "Bearer invalid" }]) {
    assert.equal((await proxy(new NextRequest(api, { headers }))).status, 401);
  }
  const denied = await proxy(new NextRequest(api, { headers: { ...splitHeaders, origin: "https://other.example", authorization: `Bearer ${token}` } }));
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get("access-control-allow-origin"), null);
  const normal = await proxy(new NextRequest(api, { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } }));
  assert.equal(normal.status, 200);
  assert.equal(normal.headers.get("access-control-allow-origin"), null);
  assert.equal(frontendBearer(new Headers({ ...splitHeaders, authorization: `Bearer ${token}` })), token);
  const loginRequest = new Request(api, { method: "POST", headers: splitHeaders });
  const response = Response.json({});
  attachFrontendSession(response, loginRequest, token);
  assert.equal(response.headers.get("X-CRM-Session"), token);
  assert.equal(permittedMutationOrigin(loginRequest), false);
  assert.equal(permittedMutationOrigin(loginRequest, true), true);
  assert.equal(permittedMutationOrigin(new Request(api, { method: "POST", headers: { ...splitHeaders, authorization: `Bearer ${token}` } })), true);
});
