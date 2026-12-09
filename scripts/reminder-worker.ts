import { loadEnvConfig } from "@next/env";
loadEnvConfig(process.cwd());
const worker = import("../src/lib/reminder-worker");

console.log("[OITS CRM] Standalone reminder background worker started (30s interval).");

async function tick() {
  const { processDueReminders } = await worker;
  const count = await processDueReminders();
  if (count > 0) {
    console.log(`[OITS CRM Worker] Delivered ${count} due reminder(s) at ${new Date().toISOString()}`);
  }
} 

void tick();
setInterval(() => {
  void tick(); 
}, 30000);
 