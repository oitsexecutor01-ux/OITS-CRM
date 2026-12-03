import { parseSheetRows, MAX_SHEET_COLUMNS } from "./google-sheets-data";

export const CALL_RESULTS = ["CONNECTED", "REJECTED", "NOT_CONNECTED"] as const;
export const CALL_SHEET_COLUMNS = ["Called", "Last Called At", "Call Result", "Call Remark", "Called By"];

// Resolve the live row by permanent ID, never by a cached row number.
export function callSheetUpdates(values: string[][], recordId: string, sheetId: number, call: {
  occurredAt: Date; outcome: string | null; summary: string; staff: { name: string };
}) {
  const { columns } = parseSheetRows(values);
  const idColumn = columns.findIndex(c => ["record id", "record_id", "id"].includes(c.toLowerCase()));
  const rowIndex = values.findIndex((row, i) => i > 0 && String(row[idColumn] ?? "").trim() === recordId);
  if (rowIndex < 1) throw new Error("The linked Record ID no longer exists in this sheet. Restore it before retrying.");
  const headers = [...columns];
  const cells = CALL_SHEET_COLUMNS.map(header => {
    let index = headers.findIndex(c => c.toLowerCase() === header.toLowerCase());
    if (index < 0) { index = headers.length; headers.push(header); }
    return index;
  });
  if (headers.length > MAX_SHEET_COLUMNS) throw new Error("Call tracking needs five columns within the 100-column sheet limit.");
  const update = (row: number, column: number, value: object, format?: object) => ({ updateCells: {
    start: { sheetId, rowIndex: row, columnIndex: column },
    rows: [{ values: [{ userEnteredValue: value, ...(format ? { userEnteredFormat: format } : {}) }] }],
    fields: format ? "userEnteredValue,userEnteredFormat.numberFormat" : "userEnteredValue",
  } });
  const requests = headers.slice(columns.length).map((header, i) => update(0, columns.length + i, { stringValue: header }));
  // Sheets date serial, displayed explicitly in India time.
  const dateSerial = call.occurredAt.getTime() / 86400000 + 25569 + 5.5 / 24;
  requests.push(update(rowIndex, cells[0], { boolValue: true }));
  requests.push(update(rowIndex, cells[1], { numberValue: dateSerial }, { numberFormat: { type: "DATE_TIME", pattern: 'dd mmm yyyy hh:mm:ss "IST"' } }));
  [call.outcome || "RESULT_PENDING", call.summary, call.staff.name].forEach((value, i) => requests.push(update(rowIndex, cells[i + 2], { stringValue: value })));
  return { requests, columnCount: headers.length };
}
