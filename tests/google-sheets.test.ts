import "./helpers/next-request-context";
import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync } from "node:crypto";
import { createRequire } from "node:module";
import { DEFAULT_SPREADSHEET_ID, mergeSheetRecords, parseSheetRows, spreadsheetIdFromInput } from "../src/lib/google-sheets-data";

test("spreadsheet links use the whole file, reject other hosts and ignore gid", () => {
  assert.equal(spreadsheetIdFromInput(`https://docs.google.com/spreadsheets/d/${DEFAULT_SPREADSHEET_ID}/edit?gid=123#gid=123`), DEFAULT_SPREADSHEET_ID);
  for (const input of ["https://evil.example/spreadsheets/d/abcdefghijklmnopqrst", "http://docs.google.com/spreadsheets/d/abcdefghijklmnopqrst", "bad"]) assert.throws(() => spreadsheetIdFromInput(input));
});
test("tabs support arbitrary columns, empty tabs and permanent IDs; unsafe data fails", () => {
  assert.deepEqual(parseSheetRows([]), { columns: [], records: [] });
  assert.deepEqual(parseSheetRows([["Name"]]), { columns: ["Name"], records: [] });
  const parsed = parseSheetRows([["Record ID", "Name", "Phone"], ["H001", "Hospital A", "001234"], [], ["H002", "Hospital B"]]);
  assert.equal(parsed.records.length, 2); assert.equal(parsed.records[0].cells.Phone, "001234");
  for (const values of [ [["Name"], ["Hospital"]], [["Record ID", "Name"], ["", "Hospital"]], [["Record ID"], ["H1"], ["H1"]], [["Record ID", "name", "NAME"]], [["Record ID", ""], ["1", "data"]], Array.from({ length: 10002 }, () => ["1"]), [["Record ID", ...Array.from({ length: 100 }, (_, i) => `Column ${i}`)], ["1"]] ]) assert.throws(() => parseSheetRows(values));
});
test("row edits and reorder update by ID; missing rows remain archived and can return", () => {
  const previous = parseSheetRows([["ID", "Name"], ["1", "Old"], ["2", "Deleted"]]).records;
  const current = parseSheetRows([["ID", "Name"], ["3", "New"], ["1", "Updated"]]).records;
  const merged = mergeSheetRecords(current, previous);
  assert.equal(merged.length, 3); assert.equal(merged[1].cells.Name, "Updated"); assert.equal(merged[2].sourceRemoved, true);
  const restored = mergeSheetRecords(previous, merged);
  assert.equal(restored.find(row => row.recordId === "2")?.sourceRemoved, false);
});

test("sync discovers/renames tabs, uses stable sheet IDs, commits atomically and preserves data on failure", async () => {
  const { prisma } = await import("../src/lib/prisma");
  const { syncGoogleSheet } = await import("../src/lib/google-sheets");
  const originalFetch = globalThis.fetch;
  const oldEmail = process.env.GOOGLE_SHEETS_CLIENT_EMAIL, oldKey = process.env.GOOGLE_SHEETS_PRIVATE_KEY;
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.GOOGLE_SHEETS_CLIENT_EMAIL = "test@example.invalid";
  process.env.GOOGLE_SHEETS_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const restores: Array<() => void> = [];
  const stub = (object: object, key: string, value: unknown) => { const old = Reflect.get(object, key); Reflect.set(object, key, value); restores.push(() => { Reflect.set(object, key, old); }); };
  let mode = "ok", claims = true, commits = 0, removed = 0, errors = 0;
  const writes: Array<{ where: { connectionId_sheetId: { sheetId: number } }; update: { name: string; records: unknown[] } }> = [];
  stub(prisma.googleSheetConnection, "updateMany", async (args: { data: { lockToken?: string; lastError?: string } }) => { if (args.data.lastError) errors++; return { count: claims ? 1 : 0 }; });
  stub(prisma.googleSheetConnection, "findUniqueOrThrow", async () => ({ id: "conn", spreadsheetId: DEFAULT_SPREADSHEET_ID }));
  stub(prisma, "$transaction", async (fn: (tx: unknown) => Promise<unknown>) => { commits++; return fn({
    googleSheetConnection: { updateMany: async () => ({ count: 1 }) },
    googleSheetCrmLink: { updateMany: async () => ({}), findUnique: async () => null, upsert: async () => ({}) },
    company: { findUnique: async () => null, create: async ({ data }: { data: object }) => ({ id: "company", ...data }) },
    contact: { findMany: async () => [], count: async () => 0, create: async ({ data }: { data: object }) => ({ id: "contact", ...data }) },
    client: { findUnique: async () => null, create: async ({ data }: { data: object }) => ({ id: "client", ...data }) },
    googleSheetCategory: {
      updateMany: async () => { removed++; },
      findUnique: async () => ({ records: parseSheetRows([["ID", "Name"], ["1", "Old"], ["2", "Missing"]]).records }),
      upsert: async (args: typeof writes[number]) => { writes.push(args); return { id: `cat-${args.where.connectionId_sheetId.sheetId}` }; },
    },
  }); });
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("oauth2.googleapis.com")) {
      assert(String(init?.body).includes("assertion=")); return Response.json({ access_token: "fake-token" });
    }
    if (mode === "forbidden") return Response.json({}, { status: 403 });
    assert.equal((init?.headers as Record<string, string>).Authorization, "Bearer fake-token");
    if (String(url).includes("values:batchGet")) {
      const range = new URL(String(url)).searchParams.getAll("ranges");
      assert.deepEqual(range, ["'Hospitals renamed'", "'Schools'", "'Empty'"]);
      return Response.json({ valueRanges: [ { values: mode === "invalid" ? [["Name"], ["No ID"]] : [["ID", "Name"], ["1", "Changed"]] }, { values: [["ID", "Name"], ["S1", "School"]] }, {} ] });
    }
    return Response.json({ properties: { title: "CRM" }, sheets: [
      { properties: { sheetId: 7, title: "Hospitals renamed", index: 0, sheetType: "GRID" } },
      { properties: { sheetId: 9, title: "Schools", index: 1, sheetType: "GRID" } },
      { properties: { sheetId: 10, title: "Empty", index: 2, sheetType: "GRID" } },
    ] });
  };
  try {
    assert.deepEqual(await syncGoogleSheet("conn"), { categories: 3, rows: 2 });
    assert.equal(writes[0].where.connectionId_sheetId.sheetId, 7); assert.equal(writes[0].update.name, "Hospitals renamed");
    assert.equal((writes[0].update.records[1] as { sourceRemoved: boolean }).sourceRemoved, true);
    assert.equal(removed, 1);
    mode = "invalid"; await assert.rejects(syncGoogleSheet("conn"), /Record ID/); assert.equal(commits, 1);
    mode = "forbidden"; await assert.rejects(syncGoogleSheet("conn"), /Viewer/); assert.equal(commits, 1); assert.equal(errors, 2);
    claims = false; await assert.rejects(syncGoogleSheet("conn"), /already running/); assert.equal(commits, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (oldEmail === undefined) delete process.env.GOOGLE_SHEETS_CLIENT_EMAIL; else process.env.GOOGLE_SHEETS_CLIENT_EMAIL = oldEmail;
    if (oldKey === undefined) delete process.env.GOOGLE_SHEETS_PRIVATE_KEY; else process.env.GOOGLE_SHEETS_PRIVATE_KEY = oldKey;
    restores.reverse().forEach(restore => restore());
  }
});

test("unauthenticated sessions and legacy staff cannot access sheet management", async () => {
  const require = createRequire(import.meta.url);
  const { workAsyncStorage } = require("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = require("next/dist/server/app-render/work-unit-async-storage.external");
  const { prisma } = await import("../src/lib/prisma");
  const { signSessionToken, SESSION_COOKIE_NAME } = await import("../src/lib/auth");
  const list = await import("../src/app/api/sheets/route");
  const sync = await import("../src/app/api/sheets/sync/route");
  const records = await import("../src/app/api/sheets/records/route");
  const oldFind = prisma.user.findUnique;
  const user = { id: "staff", name: "Staff", email: "staff@example.invalid", role: "SALES_STAFF", isActive: true };
  Reflect.set(prisma.user, "findUnique", async () => user);
  const token = await signSessionToken({ sub: user.id, name: user.name, email: user.email, role: "SALES_STAFF" });
  let authenticated = false;
  const run = (fn: () => Promise<Response>): Promise<Response> => workAsyncStorage.run({ route: "/api/sheets" }, () => workUnitAsyncStorage.run({ type: "request", phase: "render", cookies: { get: (name: string) => authenticated && name === SESSION_COOKIE_NAME ? { value: token } : undefined } }, fn));
  const handlers = [() => list.GET(), () => list.POST(new Request("http://localhost/api/sheets", { method: "POST", body: "{}" })), () => sync.POST(new Request("http://localhost/api/sheets/sync", { method: "POST", body: "{}" })), () => records.GET(new Request("http://localhost/api/sheets/records?categoryId=private"))];
  try {
    for (const fn of handlers) assert.equal((await run(fn)).status, 401);
    authenticated = true;
    for (const role of ["SALES_STAFF", "SALES_MANAGER", "DELIVERY_STAFF"]) {
      user.role = role;
      for (const fn of handlers) assert.equal((await run(fn)).status, 403);
    }
  } finally { prisma.user.findUnique = oldFind; }
});
