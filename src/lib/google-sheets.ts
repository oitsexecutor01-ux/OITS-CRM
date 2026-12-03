import { createPrivateKey, randomUUID, sign } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { mergeSheetRecords, parseSheetRows, SHEETS_INTERVAL_MS, type SheetRecord } from "./google-sheets-data";
import { mapSheetCrmFields, syncSheetCrmRecord } from "./google-sheets-crm";

export class SheetSyncError extends Error {
  constructor(message: string, public status = 400) { super(message); }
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

interface Tab { sheetId: number; title: string; index: number; sheetType: string }
export async function syncGoogleSheet(connectionId: string) {
  const token = randomUUID();
  const now = new Date();
  const claimed = await prisma.googleSheetConnection.updateMany({
    where: { id: connectionId, enabled: true, OR: [{ lockUntil: null }, { lockUntil: { lt: now } }] },
    data: { lockToken: token, lockUntil: new Date(now.getTime() + 15 * 60 * 1000), lastAttemptAt: now },
  });
  if (!claimed.count) throw new SheetSyncError("Sync is already running, or this connection is paused.", 409);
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
    const result = await prisma.$transaction(async tx => {
      const owned = await tx.googleSheetConnection.updateMany({
        where: { id: connectionId, lockToken: token, lockUntil: { gt: syncedAt }, enabled: true },
        data: { title: metadata.properties.title, lastSyncedAt: syncedAt, lastError: null, lockToken: null, lockUntil: null },
      });
      if (!owned.count) throw new SheetSyncError("Sync lease expired. Please retry.", 409);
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
      return { categories: snapshots.length, rows };
    }, { timeout: 60000 });
    return result;
  } catch (error) {
    const message = error instanceof SheetSyncError ? error.message : "Sync failed. Existing data was preserved. Check the server and try again.";
    await prisma.googleSheetConnection.updateMany({ where: { id: connectionId, lockToken: token }, data: { lastError: message, lockToken: null, lockUntil: null } });
    if (error instanceof SheetSyncError) throw error;
    throw new SheetSyncError(message, 502);
  }
}

let processing = false;
export async function processGoogleSheetSyncs() {
  if (processing || !googleSheetsConfig().configured) return;
  processing = true;
  try {
    const due = new Date(Date.now() - SHEETS_INTERVAL_MS);
    const connections = await prisma.googleSheetConnection.findMany({ where: { enabled: true, OR: [{ lastAttemptAt: null }, { lastAttemptAt: { lte: due } }] }, select: { id: true } });
    for (const connection of connections) await syncGoogleSheet(connection.id).catch(() => {});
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
