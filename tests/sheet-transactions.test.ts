import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { prisma } from "../src/lib/prisma";
import { runSheetTransaction, sheetSyncFailure, SheetSyncError } from "../src/lib/google-sheets";

const dbError = (code: string) => new Prisma.PrismaClientKnownRequestError("Transaction failed", { code, clientVersion: "6" });

test("sheet writes allow remote database round trips and retry a rolled-back transaction once", async t => {
  const original = prisma.$transaction;
  t.after(() => { prisma.$transaction = original; });
  let attempts = 0;
  let pendingWrites = 0;
  let committedWrites = 0;
  Reflect.set(prisma, "$transaction", async (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options: { timeout: number; maxWait: number }) => {
    attempts++;
    assert.equal(options.timeout, 180000, "A nine-row sync no longer uses the previous 60-second limit");
    assert.equal(options.maxWait, 10000);
    pendingWrites = 0;
    const result = await work(prisma);
    if (attempts === 1) { pendingWrites = 0; throw dbError("P2028"); }
    committedWrites += pendingWrites;
    return result;
  });
  const result = await runSheetTransaction(9, async () => { pendingWrites += 9; return { rows: 9 }; });
  assert.deepEqual(result, { rows: 9 });
  assert.equal(attempts, 2);
  assert.equal(committedWrites, 9, "A rollback/retry does not duplicate committed rows");
});

test("large sheet transaction budgets are bounded; write conflicts retry but access errors do not", async t => {
  const original = prisma.$transaction;
  t.after(() => { prisma.$transaction = original; });
  let attempts = 0;
  Reflect.set(prisma, "$transaction", async (work: (tx: Prisma.TransactionClient) => Promise<unknown>, options: { timeout: number }) => {
    attempts++;
    assert.equal(options.timeout, 300000);
    if (attempts === 1) throw dbError("P2034");
    return work(prisma);
  });
  assert.equal(await runSheetTransaction(10000, async () => "ok"), "ok");
  assert.equal(attempts, 2);
  attempts = 0;
  const denied = new SheetSyncError("Sync lease expired", 409);
  Reflect.set(prisma, "$transaction", async () => { attempts++; throw denied; });
  await assert.rejects(runSheetTransaction(9, async () => "unused"), error => error === denied);
  assert.equal(attempts, 1);
});

test("persistent closed transactions stop after two attempts and return a useful timeout message", async t => {
  const original = prisma.$transaction;
  t.after(() => { prisma.$transaction = original; });
  let attempts = 0;
  const failure = dbError("P2028");
  Reflect.set(prisma, "$transaction", async () => { attempts++; throw failure; });
  await assert.rejects(runSheetTransaction(9, async () => "unused"), error => error === failure);
  assert.equal(attempts, 2);
  const friendly = sheetSyncFailure(failure);
  assert.equal(friendly.status, 503);
  assert.match(friendly.message, /Database timed out/);
  assert.match(friendly.message, /Existing data was preserved/);
  assert.match(friendly.message, /Sync now/);
  assert.equal(sheetSyncFailure(dbError("P2034")).status, 409);
  assert.equal(sheetSyncFailure(dbError("P2022")).status, 503);
  const custom = new SheetSyncError("Choose a valid Record ID", 400);
  assert.equal(sheetSyncFailure(custom), custom);
});
