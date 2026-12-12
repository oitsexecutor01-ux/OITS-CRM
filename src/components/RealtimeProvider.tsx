"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { LIVE_CHANGE, REALTIME_TOPICS, type RealtimeChange, type RealtimeTopic } from "@/lib/realtime/topics";

// The relay serves its matching Socket.IO client bundle. This keeps the CRM
// deploy independent of the persistent socket server and avoids version drift.
interface LiveSocket {
  connected: boolean;
  connect(): LiveSocket;
  disconnect(): LiveSocket;
  on(event: "connect" | "disconnect" | "connect_error" | "crm:reauthenticate", listener: () => void): LiveSocket;
  on(event: "crm:changed", listener: (event: RealtimeChange) => void): LiveSocket;
}
type SocketFactory = (url: string, options: {
  autoConnect: boolean; reconnectionDelay: number; reconnectionDelayMax: number;
  auth: (callback: (auth: { token: string }) => void) => void;
}) => LiveSocket;
let clientBundle: Promise<SocketFactory> | undefined;
function loadSocketClient(url: string): Promise<SocketFactory> {
  if (clientBundle) return clientBundle;
  clientBundle = new Promise((resolve, reject) => {
    const source = new URL("/socket.io/socket.io.js", url);
    if (source.protocol !== "https:" && !(source.protocol === "http:" && ["localhost", "127.0.0.1"].includes(source.hostname))) {
      reject(new Error("Realtime requires HTTPS.")); return;
    }
    const script = document.createElement("script");
    script.src = source.href; script.async = true;
    const fail = () => { clearTimeout(timer); script.remove(); clientBundle = undefined; reject(new Error("Realtime server unavailable.")); };
    const timer = setTimeout(fail, 10000);
    script.onload = () => {
      clearTimeout(timer);
      const factory = (window as Window & { io?: SocketFactory }).io;
      if (factory) resolve(factory); else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return clientBundle;
}

const LiveContext = createContext(false);
export function RealtimeProvider({ userId, children }: { userId?: string; children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    let socket: LiveSocket | undefined;
    const refresh = (topics: RealtimeTopic[] = []) => window.dispatchEvent(new CustomEvent<RealtimeChange>(LIVE_CHANGE, { detail: { topics } }));
    let live = false;
    let ticks = 0;
    async function start() {
      const response = await fetch("/api/realtime/session", { cache: "no-store" });
      if (!response.ok) return;
      const config = await response.json();
      if (!active || !config.enabled) return;
      const io = await loadSocketClient(config.url);
      if (!active) return;
      socket = io(config.url, {
        autoConnect: false, reconnectionDelay: 1000, reconnectionDelayMax: 10000,
        auth: callback => {
          void fetch("/api/realtime/session", { cache: "no-store" }).then(async response => {
            if (!response.ok) throw new Error("Authentication required");
            const data = await response.json();
            if (active) callback({ token: data.token });
          }).catch(() => { if (active) callback({ token: "" }); });
        },
      });
      socket.on("connect", () => { if (active) { live = true; setConnected(true); refresh(); } });
      socket.on("disconnect", () => { if (active) { live = false; setConnected(false); } });
      socket.on("connect_error", () => { if (active) { live = false; setConnected(false); } });
      socket.on("crm:changed", (event: RealtimeChange) => {
        if (active && event && Array.isArray(event.topics)) refresh(event.topics.filter(topic => REALTIME_TOPICS.includes(topic)));
      });
      socket.on("crm:reauthenticate", () => {
        setTimeout(() => { if (active) { socket?.disconnect(); socket?.connect(); } }, 250);
      });
      socket.connect();
    }
    void start().catch(() => {});
    // Refresh periodically even when connected: missed publish requests and
    // background imports must recover without requiring a browser reload.
    const timer = setInterval(() => { ticks++; if (!document.hidden && (!live || ticks % 4 === 0)) refresh(); }, 15000);
    const focus = () => { if (!document.hidden) { refresh(); if (socket && !socket.connected) socket.connect(); } };
    window.addEventListener("online", focus);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      active = false; socket?.disconnect(); clearInterval(timer);
      window.removeEventListener("online", focus); window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus);
    };
  }, [userId]);
  return <LiveContext.Provider value={connected}>{children}</LiveContext.Provider>;
}

export function useRealtimeConnected() { return useContext(LiveContext); }

// Re-read data in place; never reload the browser, remount a page or reset forms.
export function useLiveRefresh(topics: readonly RealtimeTopic[], refresh: (signal: AbortSignal) => unknown, enabled: boolean | "changes-only" = true) {
  const latest = useRef({ topics, refresh, enabled });
  useEffect(() => { latest.current = { topics, refresh, enabled }; });
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let pending = false;
    let deferred = false;
    const flush = async () => {
      timer = undefined;
      if (!latest.current.enabled || controller.signal.aborted) return;
      if (document.hidden) {
        deferred = latest.current.enabled === "changes-only";
        return;
      }
      deferred = false;
      if (running) { pending = true; return; }
      running = true;
      try { await latest.current.refresh(controller.signal); } catch { /* Page owns its error UI. */ }
      finally {
        running = false;
        if (pending && !controller.signal.aborted) { pending = false; timer = setTimeout(() => void flush(), 200); }
      }
    };
    const changed = (event: Event) => {
      const incoming = (event as CustomEvent<RealtimeChange>).detail?.topics;
      if (!incoming?.length && latest.current.enabled === "changes-only") return;
      if (incoming?.length && !incoming.some(topic => latest.current.topics.includes(topic))) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), 200);
    };
    const resume = () => {
      if (deferred && !document.hidden && !timer) void flush();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener(LIVE_CHANGE, changed);
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener(LIVE_CHANGE, changed);
    };
  }, []);
}
