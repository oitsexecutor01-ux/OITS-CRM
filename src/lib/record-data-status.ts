export type DataTemperature = "HOT" | "WARM" | "COLD" | null;
export type StatusReference = { step: "DATA" | "LEADS" | "ENQUIRY" | "CLIENTS"; id: string };
export type RecordStatus = { dataRecordId: string; status: DataTemperature } | null;
export const DATA_STATUS_CHANGED = "crm-data-status-changed";
export const DATA_STATUS_STORAGE_KEY = "crm-data-status-change";
export const statusReferenceKey = (ref: StatusReference) => `${ref.step}:${ref.id}`;
export function readDataTemperature(payload: unknown): DataTemperature {
  const value = payload && typeof payload === "object" && "status" in payload ? payload.status : null;
  return value === "HOT" || value === "WARM" || value === "COLD" ? value : null;
}
export function announceDataStatus(id: string, status: DataTemperature) {
  const change = { id, status, at: Date.now() };
  window.dispatchEvent(new CustomEvent(DATA_STATUS_CHANGED, { detail: change }));
  try { localStorage.setItem(DATA_STATUS_STORAGE_KEY, JSON.stringify(change)); } catch { /* Same-tab updates still work. */ }
}
