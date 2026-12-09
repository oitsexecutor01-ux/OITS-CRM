export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startReminderWorker } = await import("@/lib/reminder-worker");
    if (!process.env.VERCEL) startReminderWorker(30000);
    const { startGoogleSheetsWorker } = await import("@/lib/google-sheets");
    startGoogleSheetsWorker();
  }
}
