"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DATA_STATUS_CHANGED, DATA_STATUS_STORAGE_KEY, readDataTemperature, statusReferenceKey, type StatusReference, type RecordStatus } from "@/lib/record-data-status";

type StatusContext = { register: (ref: StatusReference) => () => void; statuses: Record<string, RecordStatus>; unavailable: boolean };
const Context = createContext<StatusContext>({ register: () => () => {}, statuses: {}, unavailable: false });

export function DataStatusProvider({ children }: { children: ReactNode }) {
  const counts = useRef(new Map<string, number>());
  const [references, setReferences] = useState<StatusReference[]>([]);
  const [statuses, setStatuses] = useState<Record<string, RecordStatus>>({});
  const [revision, setRevision] = useState(0);
  useLiveRefresh(["data", "leads", "enquiries", "clients", "campaigns"], () => setRevision(value => value + 1));
  const [unavailable, setUnavailable] = useState(false);
  const register = useCallback((ref: StatusReference) => {
    const key = statusReferenceKey(ref);
    const count = counts.current.get(key) || 0;
    counts.current.set(key, count + 1);
    if (!count) setReferences(current => [...current, ref]);
    return () => {
      const remaining = (counts.current.get(key) || 1) - 1;
      if (remaining) counts.current.set(key, remaining);
      else { counts.current.delete(key); setReferences(current => current.filter(item => statusReferenceKey(item) !== key)); }
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    // Batch all visible rows, instead of fetching separately for every badge.
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result: Record<string, RecordStatus> = {};
          for (let offset = 0; offset < references.length; offset += 200) {
            const response = await fetch("/api/data/statuses", { method: "POST", cache: "no-store", signal: controller.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(references.slice(offset, offset + 200)) });
            if (!response.ok) throw new Error("Unable to load data statuses.");
            Object.assign(result, (await response.json()).statuses);
          }
          if (!controller.signal.aborted) { setStatuses(result); setUnavailable(false); }
        } catch { if (!controller.signal.aborted) setUnavailable(true); }
      })();
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [references, revision]);
  useEffect(() => {
    const change = (detail: unknown) => {
      if (detail && typeof detail === "object" && "id" in detail && typeof detail.id === "string") {
        const id = detail.id;
        const status = readDataTemperature(detail);
        setStatuses(current => Object.fromEntries(Object.entries(current).map(([key, value]) => [key, value?.dataRecordId === id ? { ...value, status } : value])));
      }
      setRevision(value => value + 1);
    };
    const local = (event: Event) => change((event as CustomEvent).detail);
    const storage = (event: StorageEvent) => {
      if (event.key !== DATA_STATUS_STORAGE_KEY) return;
      try { change(JSON.parse(event.newValue || "null")); } catch { change(null); }
    };
    const focus = () => setRevision(value => value + 1);
    window.addEventListener(DATA_STATUS_CHANGED, local);
    window.addEventListener("storage", storage);
    window.addEventListener("focus", focus);
    return () => { window.removeEventListener(DATA_STATUS_CHANGED, local); window.removeEventListener("storage", storage); window.removeEventListener("focus", focus); };
  }, []);
  const value = useMemo(() => ({ register, statuses, unavailable }), [register, statuses, unavailable]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useRecordDataStatus(step: StatusReference["step"] | undefined, id: string | undefined) {
  const { register, statuses, unavailable } = useContext(Context);
  useEffect(() => {
    if (step && id) return register({ step, id });
  }, [register, step, id]);
  return { recordStatus: step && id ? statuses[statusReferenceKey({ step, id })] : undefined, unavailable };
}

export function RecordDataStatus({ step, recordId }: { step?: string | null; recordId?: string | null }) {
  const knownStep = step === "DATA" || step === "LEADS" || step === "ENQUIRY" || step === "CLIENTS" ? step : undefined;
  const { recordStatus, unavailable } = useRecordDataStatus(knownStep, recordId || undefined);
  if (!knownStep || !recordId) return null;
  if (unavailable) return <span className="text-xs text-slate-400">Data status unavailable</span>;
  if (!recordStatus?.status) return null;
  const status = recordStatus.status;
  const style = status === "HOT" ? "border-rose-200 bg-rose-50 text-rose-700" : status === "WARM" ? "border-amber-200 bg-amber-50 text-amber-700" : "border-sky-200 bg-sky-50 text-sky-700";
  return <span aria-label={`Data status: ${status}`} className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${style}`}>{status[0] + status.slice(1).toLowerCase()}</span>;
}
