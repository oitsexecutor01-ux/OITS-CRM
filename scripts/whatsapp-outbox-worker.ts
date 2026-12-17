import { setTimeout as delay } from "node:timers/promises";
import { loadEnvConfig } from "@next/env";

async function main() {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  const { runOutboxBatch } = await import("../src/lib/whatsapp/outbox");
  let stopping = false;
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { stopping = true; });
  while (!stopping) {
    try { await runOutboxBatch(); }
    catch { console.error("[WhatsApp outbox] Database unavailable. Retrying."); }
    if (!stopping) await delay(5000);
  }
  const { systemPrisma } = await import("../src/lib/prisma");
  await systemPrisma.$disconnect();
}

void main().catch(() => { process.exitCode = 1; console.error("[WhatsApp outbox] Worker startup failed."); });
