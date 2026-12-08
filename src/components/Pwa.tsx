"use client";

import { useEffect, useState } from "react";

interface InstallPromptEvent extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function RegisterServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      // Development navigation and HMR must go straight to the dev server.
      // Remove only this app's worker; do not reload an open form on changes.
      if (process.env.NODE_ENV !== "production") {
        void navigator.serviceWorker.getRegistrations().then(registrations => Promise.all(
          registrations.filter(registration => {
            const worker = registration.active || registration.waiting || registration.installing;
            return worker && new URL(worker.scriptURL).pathname === "/sw.js";
          }).map(registration => registration.unregister())
        )).catch(() => {});
        return;
      }
      navigator.serviceWorker.register("/sw.js").catch((error: unknown) => {
        console.warn("OITS CRM service worker registration failed.", error);
      });
    }
  }, []);

  return null;
}

export function InstallApp() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const capturePrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    const markInstalled = () => setInstalled(true);

    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", markInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", markInstalled);
    };
  }, []);

  async function install() {
    if (!installPrompt) return;
    setInstallPrompt(null);
    try {
      const { outcome } = await installPrompt.prompt();
      if (outcome === "accepted") setInstalled(true);
    } catch {
      // The browser-menu instructions stay available if the prompt fails.
    }
  }

  if (installed) return null;

  const linkStyle = "cursor-pointer text-sm font-medium text-indigo-700 hover:text-indigo-900";

  return (
    <div className="mt-5 border-t border-slate-200 pt-4 [@media(display-mode:standalone)]:hidden">
      {installPrompt ? (
        <button type="button" onClick={install} className={linkStyle}>
          Install OITS CRM
        </button>
      ) : (
        <details>
          <summary className={linkStyle}>Install OITS CRM</summary>
          <div className="mt-2 space-y-1 text-xs leading-relaxed text-slate-600">
            <p><strong>Android Chrome:</strong> Open the menu and choose Add to home screen, then Install.</p>
            <p><strong>iPhone or iPad Safari:</strong> Tap Share, then Add to Home Screen. Turn on Open as Web App if shown.</p>
          </div>
        </details>
      )}
    </div>
  );
}
