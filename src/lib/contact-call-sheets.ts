import { prisma } from "./prisma";
import { accessToken, googleGet } from "./google-sheets";
import { callSheetUpdates } from "./contact-call-data";

export async function syncContactCall(contactId: string) {
  try {
    const links = await prisma.googleSheetCrmLink.findMany({ where: { contactId }, select: { id: true, category: { select: { connectionId: true } } } });
    if (!links.length) return { status: "NOT_LINKED", message: "This contact is not linked to a Google Sheet." };
    const token = await accessToken(true);
    for (const source of links) {
      await prisma.$transaction(async tx => {
        // Serialize with sync/import and connection replacement for the entire remote write.
        await tx.$queryRaw`SELECT "id" FROM "GoogleSheetConnection" WHERE "id" = ${source.category.connectionId} FOR UPDATE`;
        const link = await tx.googleSheetCrmLink.findUnique({ where: { id: source.id }, include: { category: { include: { connection: true } } } });
        if (!link || link.contactId !== contactId) throw new Error("The sheet link changed. Refresh before retrying.");
        const { category } = link;
        const connection = category.connection;
        if (!connection.enabled) throw new Error("Sheet sync is paused. Enable the connection before retrying.");
        if (link.sourceRemoved || category.sourceRemoved) throw new Error("The source row or tab is removed. Restore it and sync before retrying.");
        if (connection.lockUntil && connection.lockUntil > new Date()) throw new Error("Sheet sync is running. Retry the call update shortly.");
        const call = await tx.activity.findFirst({ where: { contactId, type: "CALL" }, orderBy: [{ occurredAt: "desc" }, { id: "desc" }], include: { staff: { select: { name: true } } } });
        if (!call) throw new Error("No call record to sync.");
        const metadata = await googleGet(`${connection.spreadsheetId}?fields=sheets(properties(sheetId,title,gridProperties(columnCount)))`, token);
        const tab = metadata.sheets?.find((s: { properties: { sheetId: number } }) => s.properties.sheetId === category.sheetId)?.properties;
        if (!tab) throw new Error("The linked sheet tab no longer exists.");
        const range = encodeURIComponent(`'${tab.title.replace(/'/g, "''")}'`);
        const snapshot = await googleGet(`${connection.spreadsheetId}/values/${range}?valueRenderOption=FORMATTED_VALUE`, token);
        const { requests, columnCount } = callSheetUpdates(snapshot.values || [], link.recordId, category.sheetId, call);
        const batch: object[] = [...requests];
        if (columnCount > tab.gridProperties.columnCount) batch.unshift({ appendDimension: { sheetId: category.sheetId, dimension: "COLUMNS", length: columnCount - tab.gridProperties.columnCount } });
        const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${connection.spreadsheetId}:batchUpdate`, {
          method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ requests: batch }), signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) throw new Error(response.status === 403
          ? "Share this spreadsheet with the Google service account as Editor, then retry."
          : "Google Sheet update failed. Retry shortly; CRM call data is saved.");
      }, { timeout: 120000, maxWait: 5000 });
    }
    return { status: "SYNCED", message: "Call details updated in Google Sheet." };
  } catch (error) {
    return { status: "FAILED", message: error instanceof Error ? error.message : "Sheet update failed. Retry shortly." };
  }
}
