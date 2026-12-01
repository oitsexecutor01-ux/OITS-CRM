import crypto from "crypto";
import { prisma } from "./prisma";
import { normalizePhone } from "./validators";

export function getIntegrationConfigStatus() {
  const whatsappConfigured = Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
  );
  const aiCallingConfigured = Boolean(
    process.env.AI_CALLING_API_URL && process.env.AI_CALLING_API_KEY
  );
  const oculixConfigured = Boolean(process.env.OCULIX_WEBHOOK_SECRET);

  return {
    whatsapp: {
      configured: whatsappConfigured,
      mode: whatsappConfigured ? ("LIVE" as const) : ("SANDBOX" as const),
      webhookVerifyConfigured: Boolean(process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN),
      signatureValidationConfigured: Boolean(process.env.WHATSAPP_APP_SECRET),
    },
    aiCalling: {
      configured: aiCallingConfigured,
      mode: aiCallingConfigured ? ("LIVE" as const) : ("SANDBOX" as const),
      webhookSecretConfigured: Boolean(process.env.AI_CALLING_WEBHOOK_SECRET),
    },
    oculixAi: {
      configured: oculixConfigured,
      mode: oculixConfigured ? ("LIVE" as const) : ("SANDBOX" as const),
    },
  };
}

export function verifyHmacSha256(
  rawBody: string,
  signatureHeader: string | null,
  secret: string | undefined
): boolean {
  if (!secret) return false;
  if (!signatureHeader) return false;
  const cleanSig = signatureHeader.replace(/^sha256=/i, "");
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(cleanSig), Buffer.from(expected));
  } catch {
    return false;
  }
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxAttempts = 3
): Promise<{ response: Response; attempts: number }> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(10000) });
      if (response.status < 500 || attempt === maxAttempts) {
        return { response, attempts: attempt };
      }
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts) throw err;
    }
    await new Promise((r) => setTimeout(r, attempt * 300));
  }
  throw lastError instanceof Error ? lastError : new Error("Request failed after retries");
}

export async function findMatchingContactAndCompany(
  phone: string | null | undefined,
  email?: string | null | undefined
) {
  const normPhone = normalizePhone(phone);
  const normEmail = email ? email.trim().toLowerCase() : "";

  if (!normPhone && !normEmail) {
    return { contact: null, company: null };
  }

  const contacts = await prisma.contact.findMany({
    include: { company: true },
  });

  const matched = contacts.find((c) => {
    const p1 = normalizePhone(c.phone);
    const p2 = normalizePhone(c.whatsappNumber);
    const e = c.email ? c.email.trim().toLowerCase() : "";
    return (
      (normPhone && (p1 === normPhone || p2 === normPhone)) ||
      (normEmail && e === normEmail)
    );
  });

  if (matched) {
    return { contact: matched, company: matched.company };
  }
  return { contact: null, company: null };
}
