"use client";

export async function showBrowserNotification(title: string, body: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission === "default") {
    await Notification.requestPermission();
  }
  if (Notification.permission === "granted") {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    const options = { body, tag: "oits-crm-alarm" };
    if (registration?.active) await registration.showNotification(title, options);
    else new Notification(title, options);
  }
}
