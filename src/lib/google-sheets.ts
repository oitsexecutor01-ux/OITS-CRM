import { organizationAllowsAccess } from "./organization-status";
import { withOrganization } from "./tenant-context";
import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma, systemPrisma } from "./prisma";
import { mergeSheetRecords, parseSheetRows, SHEETS_INTERVAL_MS, type SheetRecord } from "./google-sheets-data";
import { mapSheetCrmFields, syncSheetCrmRecord } from "./google-sheets-crm";

export class SheetSyncError extends Error {
  constructor(message: string, public status = 400, public code?: string) { super(message); }
}

export function googleSheetsConfig() {
  return {
    email: process.env.GOOGLE_SHEETS_CLIENT_EMAIL || "",
    configured: Boolean(process.env.GOOGLE_SHEETS_CLIENT_EMAIL && process.env.GOOGLE_SHEETS_PRIVATE_KEY),
  };
}

export async function accessToken(write = false): Promise<string> {
  const { email, configured } = googleSheetsConfig();
  if (!configured) throw new SheetSyncError("Google access is not configured. Complete the service account setup shown below.", 503);
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({ iss: email, scope: `https://www.googleapis.com/auth/spreadsheets${write ? "" : ".readonly"}`, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 })).toString("base64url");
  let signature: string;
  try {
    const key = createPrivateKey(process.env.GOOGLE_SHEETS_PRIVATE_KEY!.replace(/\\n/g, "\n"));
    signature = sign("RSA-SHA256", Buffer.from(`${header}.${claims}`), key).toString("base64url");
  } catch { throw new SheetSyncError("The Google service account private key is invalid. Check the server configuration.", 503); }
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(20000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${header}.${claims}.${signature}` }),
  });
  if (!response.ok) throw new SheetSyncError("Google authentication failed. Check the service account key and server clock.", 502);
  const data = await response.json();
  if (typeof data.access_token !== "string") throw new SheetSyncError("Google did not return an access token.", 502);
  return data.access_token;
}

export async function googleGet(path: string, token: string) {
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${path}`, {
    cache: "no-store", headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const message = response.status === 403 || response.status === 404
      ? "Cannot read this spreadsheet. Enable Google Sheets API and share this file with the service account email as Viewer. Keep General access Restricted."
      : response.status === 429 ? "Google rate limit reached. Try again after a few minutes." : "Google Sheets could not be read. Try again later.";
    throw new SheetSyncError(message, 502);
  }
  // Read full ranges, with a response-size guard, so far-away cells cannot be silently omitted.
  const reader = response.body?.getReader();
  if (!reader) throw new SheetSyncError("Google returned an empty response.", 502);
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 25 * 1024 * 1024) {
      await reader.cancel();
      throw new SheetSyncError("Spreadsheet response exceeds 25 MB. Split large tabs into a separate spreadsheet.");
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// Fetch Google data before opening a transaction. CRM row writes can require
// several remote DB round trips; allow a bounded budget proportional to rows.
export async function runSheetTransaction<T>(rows: number, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const timeout = Math.min(300000, Math.max(180000, rows * 10000));
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, { timeout, maxWait: 10000 });
    } catch (error) {
      // These errors roll back the transaction, so a fresh attempt cannot
      // duplicate a partly committed sync. Never retry validation/access errors.
      if (attempt === 0 && error instanceof Prisma.PrismaClientKnownRequestError && ["P2028", "P2034"].includes(error.code)) continue;
      throw error;
    }
  }
}

export function sheetSyncFailure(error: unknown): SheetSyncError {
  if (error instanceof SheetSyncError) return error;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (["P2028", "P2024"].includes(error.code)) return new SheetSyncError("Database timed out while saving this sheet. Existing data was preserved. Please try Sync now again.", 503);
    if (error.code === "P2034") return new SheetSyncError("Another update interrupted this sync. Existing data was preserved. Please try Sync now again.", 409);
    if (["P2021", "P2022"].includes(error.code)) return new SheetSyncError("Database update pending. Restart the CRM server to complete setup, then try Sync now again.", 503);
    if (["P1001", "P1002", "P1017"].includes(error.code)) return new SheetSyncError("Database connection is temporarily unavailable. Existing data was preserved. Please try again shortly.", 503);
  }
  if (error instanceof Prisma.PrismaClientInitializationError) return new SheetSyncError("Database connection is temporarily unavailable. Existing data was preserved. Please try again shortly.", 503);
  return new SheetSyncError("Sync failed. Existing data was preserved. Check the server and try again.", 502);
}

export const SHEET_LEASE_MS = 90000;

interface Tab { sheetId: number; title: string; index: number; sheetType: string }
export async function syncGoogleSheet(connectionId: string) {
  const token = randomUUID();
  const now = new Date();
  const claimed = await prisma.googleSheetConnection.updateMany({
    where: { id: connectionId, enabled: true, OR: [{ lockUntil: null }, { lockUntil: { lt: now } }] },
    data: { lockToken: token, lockUntil: new Date(now.getTime() + SHEET_LEASE_MS), lastAttemptAt: now },
  });
  if (!claimed.count) {
    const connection = await prisma.googleSheetConnection.findUniqueOrThrow({ where: { id: connectionId } });
    if (connection.enabled === false) throw new SheetSyncError("This connection is paused. Click Connect before syncing.", 409, "SYNC_PAUSED");
    throw new SheetSyncError("Sync is already running. The status will update automatically.", 409, "SYNC_IN_PROGRESS");
  }
  // Renew only our own lease. A crashed/restarted worker becomes recoverable
  // after 90 seconds; a second live worker cannot take over an active sync.
  let renewing = false;
  const heartbeat = setInterval(() => {
    if (renewing) return;
    renewing = true;
    void prisma.googleSheetConnection.updateMany({
      where: { id: connectionId, lockToken: token, enabled: true },
      data: { lockUntil: new Date(Date.now() + SHEET_LEASE_MS) },
    }).catch(error => { console.error("[Google Sheets Lease Renewal Failed]:", error); }).finally(() => { renewing = false; });
  }, 30000);
  heartbeat.unref?.();
  try {
    const connection = await prisma.googleSheetConnection.findUniqueOrThrow({ where: { id: connectionId } });
    const bearer = await accessToken();
    const metadata = await googleGet(`${connection.spreadsheetId}?fields=properties(title),sheets(properties(sheetId,title,index,sheetType))`, bearer);
    const tabs: Tab[] = metadata.sheets.map((sheet: { properties: Tab }) => sheet.properties).filter((tab: Tab) => tab.sheetType === "GRID");
    // Fetch and validate every tab before changing stored data. A failed read never marks data removed.
    const snapshots: Array<{ tab: Tab; columns: string[]; records: SheetRecord[] }> = [];
    for (let offset = 0; offset < tabs.length; offset += 20) {
      const group = tabs.slice(offset, offset + 20);
      const params = new URLSearchParams({ valueRenderOption: "FORMATTED_VALUE" });
      for (const tab of group) params.append("ranges", `'${tab.title.replace(/'/g, "''")}'`);
      const batch = await googleGet(`${connection.spreadsheetId}/values:batchGet?${params}`, bearer);
      if (batch.valueRanges?.length !== group.length) throw new SheetSyncError("Incomplete Google Sheets response. Existing data was preserved.", 502);
      group.forEach((tab, index) => {
        try { snapshots.push({ tab, ...parseSheetRows(batch.valueRanges[index].values || []) }); }
        catch (error) { throw new SheetSyncError(`${tab.title}: ${error instanceof Error ? error.message : "Invalid data."}`); }
      });
    }
    const syncedAt = new Date();
    for (const snapshot of snapshots) for (const record of snapshot.records) {
      try { mapSheetCrmFields(record, snapshot.tab.title); }
      catch (error) { throw new SheetSyncError(`${snapshot.tab.title}: ${error instanceof Error ? error.message : "Invalid CRM fields."}`); }
    }
    const result = await runSheetTransaction(snapshots.reduce((sum, snapshot) => sum + snapshot.records.length, 0), async tx => {
      await tx.googleSheetCategory.updateMany({ where: { connectionId }, data: { sourceRemoved: true } });
      await tx.googleSheetCrmLink.updateMany({ where: { category: { connectionId } }, data: { sourceRemoved: true } });
      let rows = 0;
      for (const snapshot of snapshots) {
        const where = { connectionId_sheetId: { connectionId, sheetId: snapshot.tab.sheetId } };
        const previous = await tx.googleSheetCategory.findUnique({ where });
        const records = mergeSheetRecords(snapshot.records, (previous?.records || []) as unknown as SheetRecord[]);
        const data = {
          name: snapshot.tab.title, position: snapshot.tab.index, columns: snapshot.columns,
          records: records as unknown as Prisma.InputJsonValue,
          rowCount: snapshot.records.length, removedCount: records.length - snapshot.records.length,
          sourceRemoved: false, lastSyncedAt: syncedAt,
        };
        const category = await tx.googleSheetCategory.upsert({ where, create: { connectionId, sheetId: snapshot.tab.sheetId, ...data }, update: data });
        for (const record of snapshot.records) {
          try { await syncSheetCrmRecord(tx, category.id, record, snapshot.tab.title, connection.ownerId); }
          catch (error) {
            // Let database errors retain their original type; conflicts and validation remain actionable.
            if (error instanceof Prisma.PrismaClientKnownRequestError) throw error;
            throw new SheetSyncError(`${snapshot.tab.title}: ${error instanceof Error ? error.message : "CRM record sync failed."}`);
          }
        }
        rows += snapshot.records.length;
      }
      // Commit ownership is checked last: holding this row lock throughout the
      // import would block heartbeats and status polling for several minutes.
      const owned = await tx.googleSheetConnection.updateMany({
        where: { id: connectionId, lockToken: token, lockUntil: { gt: new Date() }, enabled: true },
        data: { title: metadata.properties.title, lastSyncedAt: syncedAt, lastError: null, lockToken: null, lockUntil: null },
      });
      if (!owned.count) throw new SheetSyncError("Sync lease expired. Please retry.", 409);
      return { categories: snapshots.length, rows };
    });
    return result;
  } catch (error) {
    const failure = sheetSyncFailure(error);
    console.error("[Google Sheets Sync Failed]:", error);
    // A failed error/lease write must not hide the original actionable cause.
    await prisma.googleSheetConnection.updateMany({ where: { id: connectionId, lockToken: token }, data: { lastError: failure.message, lockToken: null, lockUntil: null } }).catch(() => {});
    throw failure;
  } finally {
    clearInterval(heartbeat);
  }
}

let processing = false;
export async function processGoogleSheetSyncs() {
  if (processing || !googleSheetsConfig().configured) return;
  processing = true;
  try {
    const due = new Date(Date.now() - SHEETS_INTERVAL_MS);
    const connections = await systemPrisma.googleSheetConnection.findMany({ where: { enabled: true, OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lte: due } }] }, select: { id: true, organizationId: true } });
    for (const connection of connections) {
      if (!await organizationAllowsAccess(connection.organizationId)) continue;
      await withOrganization(connection.organizationId, () => syncGoogleSheet(connection.id)).catch(() => {});
    }
  } catch { console.error("[Google Sheets] Background sync unavailable. Check database connectivity and migration."); }
  finally { processing = false; }
}

const workerGlobal = globalThis as typeof globalThis & { googleSheetsTimer?: NodeJS.Timeout };
export function startGoogleSheetsWorker() {
  if (workerGlobal.googleSheetsTimer) return;
  workerGlobal.googleSheetsTimer = setInterval(() => { void processGoogleSheetSyncs(); }, 30000);
  workerGlobal.googleSheetsTimer.unref?.();
  void processGoogleSheetSyncs();
}
