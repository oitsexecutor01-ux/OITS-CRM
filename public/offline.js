/* Standalone fallback: runs without React, external fonts or a network connection. */
(() => {
  try {
    document.documentElement.dataset.theme = localStorage.getItem("oits-crm-theme") === "dark" ? "dark" : "light";
  } catch { /* Use the light theme if storage is unavailable. */ }
  const screen = document.getElementById("offline-screen");
  const button = document.getElementById("connection-retry");
  const title = document.getElementById("connection-title");
  const description = document.getElementById("connection-description");
  const label = document.getElementById("connection-label");
  let pending = false;
  let restored = false;
  let activeRequest = null;
  let restoreTimer;
  const offline = () => {
    clearTimeout(restoreTimer);
    restored = false;
    activeRequest?.abort();
    screen.dataset.restored = "false";
    document.getElementById("connection-symbol").textContent = "···";
    title.textContent = "You’re offline";
    description.textContent = "Check your internet connection. We’ll reconnect automatically when you’re back.";
    label.textContent = "WAITING TO RECONNECT";
  };
  const check = async () => {
    if (!navigator.onLine) { offline(); return; }
    if (pending || restored) return;
    pending = true;
    button.disabled = true;
    button.textContent = "Checking…";
    label.textContent = "CHECKING CONNECTION";
    const controller = new AbortController();
    activeRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(`/api/health/connection?t=${Date.now()}`, {
        cache: "no-store", signal: controller.signal, redirect: "error",
      });
      if (response.status !== 204 || response.headers.get("X-OITS-Connection") !== "ok") throw new Error("Unreachable");
      if (!navigator.onLine) { offline(); return; }
      restored = true;
      screen.dataset.restored = "true";
      title.textContent = "Back online!";
      description.textContent = "Opening your page…";
      label.textContent = "CONNECTION RESTORED";
      document.getElementById("connection-symbol").textContent = "✓";
      button.textContent = "Connected ✓";
      restoreTimer = setTimeout(() => {
        // The service worker keeps the original URL, including query and hash.
        if (location.pathname === "/offline.html") location.replace("/");
        else location.reload();
      }, 1100);
    } catch {
      if (!navigator.onLine) offline();
      else {
        title.textContent = "Unable to connect";
        description.textContent = "We can’t reach OITS CRM right now. We’ll keep trying to reconnect.";
        label.textContent = "WAITING TO RECONNECT";
      }
    } finally {
      clearTimeout(timeout);
      activeRequest = null;
      pending = false;
      if (!restored) { button.disabled = false; button.textContent = "↻ Try again"; }
    }
  };
  button.addEventListener("click", () => { void check(); });
  window.addEventListener("online", () => { void check(); });
  window.addEventListener("offline", offline);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void check();
  });
  setInterval(() => { if (document.visibilityState === "visible") void check(); }, 5000);
  void check();
})();
