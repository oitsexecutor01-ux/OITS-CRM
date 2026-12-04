// Search only fields explicitly passed by a page, never arbitrary record IDs or
// hidden metadata. Keep search within the records returned by access-scoped APIs.
export function matchesSearch(query: string, ...values: unknown[]): boolean {
  const normalized = query.normalize("NFKC").trim().toLocaleLowerCase();
  if (!normalized) return true;
  const flatten = (value: unknown): string[] => Array.isArray(value) ? value.flatMap(flatten)
    : typeof value === "string" || typeof value === "number" ? [String(value).normalize("NFKC").toLocaleLowerCase().replace(/[_-]/g, " ")] : [];
  const text = values.flatMap(flatten).join(" ");
  if (/^[+\d\s().-]+$/.test(normalized) && normalized.replace(/\D/g, "").length >= 3) {
    const digits = normalized.replace(/\D/g, "");
    return values.flatMap(flatten).some(value => value.replace(/\D/g, "").includes(digits));
  }
  return normalized.replace(/[_-]/g, " ").split(/\s+/).every(word => text.includes(word));
}

// Keep the original index for editable import rows after filtering.
export function searchIndexedRows<T>(rows: T[], query: string, fields: (row: T) => unknown[]) {
  return rows.map((row, index) => ({ row, index })).filter(({ row }) => matchesSearch(query, ...fields(row)));
}
