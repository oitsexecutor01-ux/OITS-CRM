import assert from "node:assert/strict";
import { test } from "node:test";
import * as XLSX from "xlsx";
import { BULK_MAX_BYTES, validateBulkFile } from "../src/lib/bulk-data-import";
import { parseBulkFileBytes } from "../src/lib/bulk-file-parser";

test("Google Sheets downloads with 30 rows parse as Excel and CSV", () => {
  const rows = [["Company Name", "Contact Name", "Mobile Number"], ...Array.from({ length: 30 }, (_, i) => [`Company ${i + 1}`, `Person ${i + 1}`, "9876543210"])];
  for (const bookType of ["xlsx", "xls", "csv"] as const) {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Sheet1");
    const bytes: ArrayBuffer = XLSX.write(book, { type: "array", bookType: bookType === "xls" ? "biff8" : bookType });
    validateBulkFile({ name: `Google Sheet.${bookType} `, type: "", size: bytes.byteLength });
    const parsed = parseBulkFileBytes(bytes, `Google Sheet.${bookType} `);
    assert.equal(parsed.rows.length, 30);
    assert.equal(parsed.suggestedMapping.companyName, "Company Name");
    assert.equal(parsed.rows[29].cells["Contact Name"], "Person 30");
    assert.equal(parsed.fileName, `Google Sheet.${bookType}`);
  }
});

test("mobile document names use spreadsheet MIME only when extension is missing", () => {
  validateBulkFile({ name: "Google Sheet", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: 100 });
  validateBulkFile({ name: "contacts.csv", type: "application/octet-stream", size: 100 });
  assert.throws(() => validateBulkFile({ name: "contacts.pdf", type: "text/csv", size: 100 }), /not an Excel or CSV/);
  assert.throws(() => validateBulkFile({ name: "Google Sheet", type: "", size: 100 }), /not an Excel or CSV/);
});

test("empty and oversized files give distinct actionable errors", () => {
  assert.throws(() => validateBulkFile({ name: "contacts.csv", type: "", size: 0 }), /empty/);
  validateBulkFile({ name: "contacts.xlsx", type: "", size: 6 * 1024 * 1024 });
  assert.throws(() => validateBulkFile({ name: "contacts.csv", type: "", size: BULK_MAX_BYTES + 1 }), /limit is 20 MB/);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([["Company"], ["Example"]]), "Sheet1");
  const bytes = XLSX.write(book, { type: "array", bookType: "xlsx" });
  assert.throws(() => parseBulkFileBytes(bytes, "a.xlsx", "Missing"), /worksheet/);
  assert.throws(() => parseBulkFileBytes(bytes, "a.xlsx", undefined, 0), /header row/);
});
