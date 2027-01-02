"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { dueRefresh, SYNC_INTERVAL, PRIORITY_INTERVAL } from "@/lib/realtime/refresh-policy";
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
type RefreshEvent = RealtimeChange & { priorityOnly?: boolean };
let lastInteraction = 0;

export function isInteracting() {
  const focused = document.activeElement;
  return Date.now() - lastInteraction < 900
    || !!focused?.matches("input, textarea, select, [contenteditable=true]")
    || !!document.querySelector('[aria-modal="true"]');
}
export function RealtimeProvider({ userId, children }: { userId?: string; children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    let socket: LiveSocket | undefined;
    let reauthTimer: ReturnType<typeof setTimeout> | undefined;
    const refresh = (topics: RealtimeTopic[] = [], priorityOnly = false) => window.dispatchEvent(new CustomEvent<RefreshEvent>(LIVE_CHANGE, { detail: { topics, priorityOnly } }));
    let live = false;
    let starting = false;
    let failedAttempts = 0;
    let nextSessionAttemptAt = 0;
    let lastSync = Date.now();
    let lastPrioritySync = lastSync;
    const scheduleRetryBackoff = () => {
      failedAttempts += 1;
      const base = Math.min(300_000, 30_000 * 2 ** (failedAttempts - 1));
      const jitter = Math.floor(Math.random() * Math.min(5_000, base * 0.2));
      nextSessionAttemptAt = Date.now() + base + jitter;
    };
    async function start() {
      const response = await fetch("/api/realtime/session", { cache: "no-store" });
      if (!response.ok) { scheduleRetryBackoff(); return; }
      const config = await response.json();
      if (!active) return;
      if (!config.enabled) { scheduleRetryBackoff(); return; }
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
      socket.on("connect", () => { if (active) { live = true; failedAttempts = 0; nextSessionAttemptAt = 0; lastSync = Date.now(); setConnected(true); refresh(); } });
      socket.on("disconnect", () => { if (active) { live = false; setConnected(false); } });
      socket.on("connect_error", () => { if (active) { live = false; setConnected(false); } });
      socket.on("crm:changed", (event: RealtimeChange) => {
        if (active && event && Array.isArray(event.topics)) {
          const topics = event.topics.filter(topic => REALTIME_TOPICS.includes(topic));
          if (topics.length) refresh(topics);
        }
      });
      socket.on("crm:reauthenticate", () => {
        clearTimeout(reauthTimer);
        reauthTimer = setTimeout(() => { if (active) { socket?.disconnect(); socket?.connect(); } }, 250);
      });
      socket.connect();
    }
    const ensureConnection = () => {
      if (socket || starting || !active || Date.now() < nextSessionAttemptAt) return;
      starting = true;
      void start().catch(() => { scheduleRetryBackoff(); }).finally(() => { starting = false; });
    };
    ensureConnection();
    const timer = setInterval(() => {
      if (document.hidden) return;
      const now = Date.now();
      const due = dueRefresh(now, lastSync, lastPrioritySync, live);
      if (due === "all") {
        lastSync = now;
        lastPrioritySync = now;
        refresh();
        ensureConnection();
      } else if (due === "priority") {
        lastPrioritySync = now;
        refresh([], true);
      }
    }, PRIORITY_INTERVAL);
    const focus = () => {
      if (document.hidden) return;
      ensureConnection();
      if (socket && !socket.connected) socket.connect();
      if (Date.now() - lastSync >= SYNC_INTERVAL) {
        lastSync = Date.now();
        lastPrioritySync = lastSync;
        refresh();
      }
    };
    const interaction = () => { lastInteraction = Date.now(); };
    window.addEventListener("online", focus);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    window.addEventListener("scroll", interaction, true);
    window.addEventListener("input", interaction, true);
    window.addEventListener("pointerdown", interaction, true);
    window.addEventListener("keydown", interaction, true);
    return () => {
      active = false; clearTimeout(reauthTimer); socket?.disconnect(); clearInterval(timer); setConnected(false);
      window.removeEventListener("online", focus); window.removeEventListener("focus", focus); document.removeEventListener("visibilitychange", focus);
      window.removeEventListener("scroll", interaction, true);
      window.removeEventListener("input", interaction, true);
      window.removeEventListener("pointerdown", interaction, true);
      window.removeEventListener("keydown", interaction, true);
    };
  }, [userId]);
  return <LiveContext.Provider value={connected}>{children}</LiveContext.Provider>;
}

export function useRealtimeConnected() { return useContext(LiveContext); }

// Re-read data in place; never reload the browser, remount a page or reset forms.
export function useLiveRefresh(topics: readonly RealtimeTopic[], refresh: (signal: AbortSignal) => unknown, enabled: boolean | "changes-only" = true, priority = false) {
  const latest = useRef({ topics, refresh, enabled, priority });
  useEffect(() => { latest.current = { topics, refresh, enabled, priority }; });
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;
    let pending = false;
    const schedule = (delay = 200) => {
      if (!timer && !controller.signal.aborted) timer = setTimeout(() => void flush(), delay);
    };
    const flush = async () => {
      timer = undefined;
      if (!pending || running || controller.signal.aborted || document.hidden) return;
      if (!latest.current.enabled || (!latest.current.priority && isInteracting())) {
        schedule(750);
        return;
      }
      pending = false;
      running = true;
      try { await latest.current.refresh(controller.signal); } catch { /* Page owns its error UI. */ }
      finally {
        running = false;
        if (pending) schedule();
      }
    };
    const changed = (event: Event) => {
      const detail = (event as CustomEvent<RefreshEvent>).detail;
      if (detail?.priorityOnly && !latest.current.priority) return;
      const incoming = detail?.topics;
      if (!incoming?.length && latest.current.enabled === "changes-only") return;
      if (incoming?.length && !incoming.some(topic => latest.current.topics.includes(topic))) return;
      pending = true;
      schedule();
    };
    const resume = () => {
      if (pending && !document.hidden) schedule();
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
