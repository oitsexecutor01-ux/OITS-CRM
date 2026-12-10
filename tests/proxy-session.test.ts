import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

test("Proxy handles public and authenticated requests without loading Prisma", () => {
  const output = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
    import assert from 'node:assert/strict';
    import Module from 'node:module';
    import { AsyncLocalStorage } from 'node:async_hooks';
    globalThis.AsyncLocalStorage = AsyncLocalStorage;
    const originalLoad = Module._load;
    Module._load = function(id, ...args) {
      if (id.includes('prisma')) throw new Error('Proxy must not import the Prisma runtime: ' + id);
      return originalLoad.call(this, id, ...args);
    };
    const { NextRequest } = await import('next/server.js');
    const { proxy } = await import('./src/proxy.ts');
    const { SESSION_COOKIE_NAME, signSessionToken } = await import('./src/lib/session-token.ts');
    assert.equal((await proxy(new NextRequest('http://localhost/platform-admin/login'))).status, 200);
    assert.equal((await proxy(new NextRequest('http://localhost/api/tasks'))).status, 401);
    const redirect = await proxy(new NextRequest('http://localhost/team'));
    assert.equal(redirect.status, 307);
    assert.equal(new URL(redirect.headers.get('location')).pathname, '/login');
    const token = await signSessionToken({ sub: 'staff', email: 'staff@example.com', name: 'Staff', role: 'SALES_STAFF' });
    const authenticated = await proxy(new NextRequest('http://localhost/api/tasks', { headers: { cookie: SESSION_COOKIE_NAME + '=' + token } }));
    assert.equal(authenticated.status, 200);
    assert.equal(authenticated.headers.get('x-middleware-request-x-crm-path'), '/api/tasks');
    console.log('proxy-isolated');
  `], { cwd: process.cwd(), encoding: "utf8", stdio: "pipe" });
  assert.equal(output.trim(), "proxy-isolated");
});
