import assert from "node:assert/strict";
import { test } from "node:test";
import { requestBulkImport } from "../src/lib/bulk-import-request";

test("import retries transient failures with the same batch but stops for validation/auth/schema errors", async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const body = { action: "COMMIT", folderId: "folder", rows: [{ rowNumber: 2 }] };
  let calls = 0;
  globalThis.fetch = async (_url, init) => {
    assert.equal(init?.body, JSON.stringify(body));
    calls++;
    if (calls === 1) throw new TypeError("Failed to fetch");
    if (calls === 2) return Response.json({ error: "Database temporarily unavailable" }, { status: 503 });
    return Response.json({ results: [{ outcome: "IMPORTED" }] });
  };
  assert.equal((await requestBulkImport(body)).results[0].outcome, "IMPORTED");
  assert.equal(calls, 3);
  for (const [status, code] of [[400, ""], [401, ""], [403, ""], [503, "SCHEMA_UPDATE_REQUIRED"]] as const) {
    calls = 0;
    globalThis.fetch = async () => { calls++; return Response.json({ error: "Needs attention", code }, { status }); };
    await assert.rejects(requestBulkImport(body), /Needs attention/);
    assert.equal(calls, 1);
  }
  calls = 0;
  globalThis.fetch = async () => { calls++; return new Response("Gateway unavailable", { status: 502 }); };
  await assert.rejects(requestBulkImport(body), /502/);
  assert.equal(calls, 3);
});
