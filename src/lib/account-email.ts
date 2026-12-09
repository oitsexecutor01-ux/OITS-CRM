// A transactional email endpoint must accept this JSON and send the supplied URL.
// No verification tokens or passwords are ever logged or returned from signup.
export async function sendAccountEmail(to: string, url: string, kind: "verify" | "invite") {
  const endpoint = process.env.ACCOUNT_EMAIL_WEBHOOK_URL;
  const secret = process.env.ACCOUNT_EMAIL_WEBHOOK_SECRET;
  if (!endpoint || !secret) throw new Error("ACCOUNT_EMAIL_NOT_CONFIGURED");
  const response = await fetch(endpoint, { method: "POST", signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json", authorization: `Bearer ${secret}` },
    body: JSON.stringify({ to, subject: kind === "verify" ? "Verify your CRM account" : "Join your CRM team", kind, url }),
  });
  if (!response.ok) throw new Error("ACCOUNT_EMAIL_DELIVERY_FAILED");
}
