import * as webpush from "web-push";
import { prisma } from "./prisma";

let workerTimer: NodeJS.Timeout | null = null;
let isProcessing = false;

function configureWebPush(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@oits.in";

  if (!publicKey || !privateKey) return false;
  webpush.setVapidDetails(subject, publicKey, privateKey);
  return true;
}

export async function processDueReminders(): Promise<number> {
  if (isProcessing) return 0;
  isProcessing = true;

  try {
    const now = new Date();
    const dueReminders = await prisma.reminder.findMany({
      where: {
        status: "PENDING",
        remindAt: { lte: now },
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            pushSubscriptions: true,
          },
        },
      },
      orderBy: { remindAt: "asc" },
      take: 50,
    });

    if (dueReminders.length === 0) return 0;

    const pushReady = configureWebPush();
    const webhookUrl = process.env.REMINDER_WEBHOOK_URL;
    let processedCount = 0;

    for (const reminder of dueReminders) {
      const claimed = await prisma.reminder.updateMany({
        where: { id: reminder.id, status: "PENDING", remindAt: reminder.remindAt, userId: reminder.userId, updatedAt: reminder.updatedAt },
        data: {
          status: "DELIVERED",
          deliveredAt: new Date(),
        },
      });

      if (claimed.count === 0) continue;
      processedCount += 1;

      if (pushReady && reminder.user.pushSubscriptions.length > 0) {
        const payload = JSON.stringify({
          title: reminder.title,
          body: reminder.message || "OITS CRM Reminder",
          url: reminder.appointmentId
            ? "/appointments"
            : reminder.followUpId
            ? "/follow-ups"
            : "/reminders",
          reminderId: reminder.id,
        });

        for (const sub of reminder.user.pushSubscriptions) {
          try {
            await webpush.sendNotification(
              {
                endpoint: sub.endpoint,
                keys: { p256dh: sub.p256dh, auth: sub.auth },
              },
              payload
            );
          } catch (err: unknown) {
            const statusCode = (err as { statusCode?: number })?.statusCode;
            if (statusCode === 404 || statusCode === 410) {
              await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
            }
          }
        }
      }

      if (webhookUrl) {
        await fetch(webhookUrl, {
          method: "POST",
          signal: AbortSignal.timeout(10000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reminderId: reminder.id,
            title: reminder.title,
            message: reminder.message,
            userEmail: reminder.user.email,
            remindAt: reminder.remindAt,
          }),
        }).catch(() => {});
      }
    }

    return processedCount;
  } catch (error) {
    console.error("[Reminder Worker Error]:", error);
    return 0;
  } finally {
    isProcessing = false;
  }
}

export function startReminderWorker(intervalMs = 30000) {
  if (workerTimer) return;
  workerTimer = setInterval(() => {
    void processDueReminders();
  }, intervalMs);
  if (typeof workerTimer.unref === "function") {
    workerTimer.unref();
  }
}
