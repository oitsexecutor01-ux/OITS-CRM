export const DEFAULT_SPREADSHEET_ID = "1Qm8IU8CTbsxha_CPZ81llAfy3UG8oiQm8r5LrmB-FOA";
export const SHEETS_INTERVAL_MS = 5 * 60 * 1000;
export const MAX_SHEET_ROWS = 10000;
export const MAX_SHEET_COLUMNS = 100;
export interface SheetRecord {
  recordId: string;
  cells: Record<string, string>;
  sourceRemoved: boolean;
}

export function spreadsheetIdFromInput(input: string): string {
  const value = input.trim();
  if (/^[\w-]{20,100}$/.test(value)) return value;
  try {
    const url = new URL(value);
    const match = url.pathname.match(/^\/spreadsheets\/d\/([\w-]{20,100})(?:\/|$)/);
    if (url.protocol === "https:" && url.hostname === "docs.google.com" && match) return match[1];
  } catch { /* Invalid input is rejected below. */ }
  throw new Error("Enter a Google Sheets URL or spreadsheet ID.");
}

export function parseSheetRows(values: string[][]): { columns: string[]; records: SheetRecord[] } {
  if (values.length > MAX_SHEET_ROWS + 1) throw new Error(`Maximum ${MAX_SHEET_ROWS} populated rows per tab. Split this tab before syncing.`);
  const rows = values.map(row => row.map(value => String(value ?? "").trim()));
  if (!rows.some(row => row.some(Boolean))) return { columns: [], records: [] };
  if (rows.length > MAX_SHEET_ROWS + 1) throw new Error(`Maximum ${MAX_SHEET_ROWS} populated rows per tab. Split this tab before syncing.`);
  if (rows.some(row => row.slice(MAX_SHEET_COLUMNS).some(Boolean))) throw new Error(`Maximum ${MAX_SHEET_COLUMNS} columns per tab.`);
  const width = Math.max(...rows.map(row => row.findLastIndex(Boolean) + 1));
  const columns = Array.from({ length: width }, (_, index) => rows[0]?.[index] || "");
  if (columns.some(column => !column)) throw new Error("Every data column must have a header in row 1.");
  const normalized = columns.map(column => column.toLowerCase());
  if (new Set(normalized).size !== columns.length) throw new Error("Column headers must be unique.");
  const idColumn = normalized.findIndex(column => ["record id", "record_id", "id"].includes(column));
  const populated = rows.slice(1).filter(row => row.some(Boolean));
  if (idColumn < 0 && populated.length) throw new Error('Add a "Record ID" column with a unique, permanent ID for each row.');
  const ids = new Set<string>();
  const records = rows.slice(1).flatMap((row, index): SheetRecord[] => {
    if (!row.some(Boolean)) return [];
    const recordId = row[idColumn];
    if (!recordId) throw new Error(`Row ${index + 2}: Record ID is required.`);
    if (ids.has(recordId)) throw new Error(`Row ${index + 2}: duplicate Record ID "${recordId}".`);
    ids.add(recordId);
    return [{ recordId, cells: Object.fromEntries(columns.map((column, index) => [column, row[index] || ""])), sourceRemoved: false }];
  });
  return { columns, records };
}

export function mergeSheetRecords(current: SheetRecord[], previous: SheetRecord[]): SheetRecord[] {
  const activeIds = new Set(current.map(record => record.recordId));
  return [...current, ...previous.filter(record => !activeIds.has(record.recordId)).map(record => ({ ...record, sourceRemoved: true }))];
}
