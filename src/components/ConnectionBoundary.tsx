"use client";

import { useEffect, useRef, useState } from "react";

type Connection = "online" | "offline" | "unreachable" | "restored";

export function ConnectionBoundary({ children }: { children: React.ReactNode }) {
  const [connection, setConnection] = useState<Connection>("online");
  const [checking, setChecking] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const retry = useRef<() => void>(() => {});

  useEffect(() => {
    let active = true;
    let current: Connection = "online";
    let failures = 0;
    let controller: AbortController | null = null;
    let restoredTimer: ReturnType<typeof setTimeout> | undefined;
    const update = (value: Connection) => {
      if (!active) return;
      current = value;
      setConnection(value);
    };
    const offline = () => {
      clearTimeout(restoredTimer);
      controller?.abort();
      controller = null;
      setChecking(false);
      update("offline");
    };
    const check = async () => {
      if (!navigator.onLine) { offline(); return; }
      if (controller || current === "restored") return;
      const request = new AbortController();
      controller = request;
      setChecking(true);
      const timeout = setTimeout(() => request.abort(), 6000);
      try {
        const response = await fetch(`/api/health/connection?t=${Date.now()}`, {
          cache: "no-store", signal: request.signal, redirect: "error",
        });
        if (response.status !== 200 || response.headers.get("X-OITS-Connection") !== "ok") {
          throw new Error("CRM is unreachable");
        }
        if (!active || controller !== request) return;
        failures = 0;
        if (current !== "online") {
          update("restored");
          restoredTimer = setTimeout(() => update("online"), 1100);
        }
      } catch {
        if (!active || controller !== request) return;
        failures += 1;
        // A single slow request must not interrupt work. Never label server errors as no internet.
        if (current !== "online" || failures >= 2) update("unreachable");
      } finally {
        clearTimeout(timeout);
        if (active && controller === request) {
          controller = null;
          setChecking(false);
        }
      }
    };
    const ONLINE_RECHECK_COOLDOWN_MS = 60_000;
    const RECOVERY_CHECK_MS = 10_000;
    let lastOnlineCheckAt = 0;
    let pollTimer: ReturnType<typeof setTimeout> | undefined;
    const stopPoll = () => {
      if (pollTimer !== undefined) { clearTimeout(pollTimer); pollTimer = undefined; }
    };
    const schedulePoll = () => {
      stopPoll();
      // Zero periodic probes while online; only poll to detect recovery when offline/unreachable.
      if (!active || document.visibilityState !== "visible" || current === "online") return;
      pollTimer = setTimeout(() => {
        if (!active || document.visibilityState !== "visible" || current === "online") return;
        void check().finally(schedulePoll);
      }, RECOVERY_CHECK_MS);
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") {
        stopPoll();
        return;
      }
      if (current === "online" && Date.now() - lastOnlineCheckAt < ONLINE_RECHECK_COOLDOWN_MS) return;
      lastOnlineCheckAt = Date.now();
      void check().finally(schedulePoll);
    };
    const onOnline = () => {
      lastOnlineCheckAt = Date.now();
      void check().finally(schedulePoll);
    };
    const onOffline = () => { offline(); schedulePoll(); };
    retry.current = () => { lastOnlineCheckAt = Date.now(); void check().finally(schedulePoll); };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    lastOnlineCheckAt = Date.now();
    void check().finally(schedulePoll);
    return () => {
      active = false;
      controller?.abort();
      stopPoll();
      clearTimeout(restoredTimer);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const visible = connection !== "online";
  useEffect(() => {
    const element = dialog.current;
    if (!element || !visible) return;
    element.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previous;
    };
  }, [visible]);

  const restored = connection === "restored";
  return <>
    {children}
    <dialog ref={dialog} className="connection-screen" data-restored={restored}
      aria-labelledby="connection-title" aria-describedby="connection-description"
      onCancel={(event) => event.preventDefault()}>
      <div className="connection-content">
        <div className="connection-brand">OITS CRM <span>STAY CONNECTED</span></div>
        <div className="connection-orbit" aria-hidden="true">
          <div className="connection-ring" /><div className="connection-ring connection-ring-outer" />
          <i className="connection-dot dot-one" /><i className="connection-dot dot-two" /><i className="connection-dot dot-three" />
          {/* A plain image uses the same locally cached asset in the offline fallback. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/branding/oits-crm-logo.png" width="88" height="88" alt="" />
          <span className="connection-symbol">{restored ? "✓" : "···"}</span>
        </div>
        <div className="connection-status" role="status" aria-live="polite">
          <span className="connection-label">{restored ? "CONNECTION RESTORED" : checking ? "CHECKING CONNECTION" : "WAITING TO RECONNECT"}</span>
          <h1 id="connection-title">{restored ? "Back online!" : connection === "unreachable" ? "Unable to connect" : "You’re offline"}</h1>
          <p id="connection-description">{restored ? "You can continue where you left off." : connection === "unreachable" ? "We can’t reach OITS CRM right now. We’ll keep trying to reconnect." : "Check your internet connection. We’ll reconnect automatically when you’re back."}</p>
        </div>
        <button className="connection-retry" type="button" disabled={checking || restored} onClick={() => retry.current()} autoFocus>
          {restored ? "Connected ✓" : checking ? "Checking…" : "↻  Try again"}
        </button>
        <p className="connection-footnote">Your open page will stay here. Unsaved changes haven’t been submitted.</p>
      </div>
    </dialog>
  </>;
}
