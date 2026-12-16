import assert from "node:assert/strict";
import { test } from "node:test";
import { retryDatabaseRead } from "../src/lib/database-read";

test("recovers a transient connection failure", async () => {
  let calls = 0;
  assert.equal(await retryDatabaseRead(async () => {
    if (++calls === 1) throw { errorCode: "P1001" };
    return "ready";
  }), "ready");
  assert.equal(calls, 2);
});

test("bounds pool retries and does not retry unrelated errors", async () => {
  for (const code of ["P2024", "P2002"]) {
    let calls = 0;
    const error = Object.assign(new Error(), { code });
    await assert.rejects(retryDatabaseRead(async () => { calls++; throw error; }), error);
    assert.equal(calls, code === "P2024" ? 2 : 1);
  }
});
