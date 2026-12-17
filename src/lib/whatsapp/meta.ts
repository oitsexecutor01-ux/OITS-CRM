import { z } from "zod";
import type { WhatsAppConnection, WhatsAppMessage } from "@prisma/client";
import { ApiError } from "../api-helpers";

const registration = z.object({
  organizationId: z.string().min(1),
  accountId: z.string().regex(/^\d+$/),
  phoneNumberId: z.string().regex(/^\d+$/),
  secretRef: z.string().regex(/^WHATSAPP_[A-Z0-9_]*ACCESS_TOKEN$/),
  verifyTokenRef: z.string().regex(/^WHATSAPP_[A-Z0-9_]*VERIFY_TOKEN$/).optional(),
});

export function metaRegistration(organizationId: string, accountId: string, phoneNumberId: string) {
  const entries = z.array(registration).parse(JSON.parse(process.env.WHATSAPP_META_CONNECTIONS || "[]"));
  const registered = entries.filter(entry => entry.phoneNumberId === phoneNumberId);
  const match = registered[0];
  if (registered.length !== 1 || !match || match.organizationId !== organizationId || match.accountId !== accountId) {
    throw new ApiError("Ask your deployment administrator to provision this phone ID for your workspace.", 422);
  }
  return match;
}

export function metaToken(connection: Pick<WhatsAppConnection, "organizationId" | "accountId" | "phoneNumberId" | "secretRef">) {
  const { secretRef } = metaRegistration(connection.organizationId, connection.accountId, connection.phoneNumberId);
  const token = connection.secretRef === secretRef && process.env[secretRef];
  if (!token) throw new ApiError("The workspace's Meta access token is unavailable.", 422);
  return token;
}

export function graphUrl(path: string) {
  const version = process.env.WHATSAPP_GRAPH_API_VERSION || "v25.0";
  if (!/^v\d+\.0$/.test(version)) throw new ApiError("The Graph API version is invalid.", 503);
  return new URL(`https://graph.facebook.com/${version}/${path}`);
}

const graphError = z.object({ error: z.object({ code: z.number().optional(), error_subcode: z.number().optional() }) }).safeParse;
export function metaError(status: number, body: unknown) {
  const result = graphError(body);
  const code = result.success ? result.data.error.code : undefined;
  const explanation: Record<number, string> = {
    190: "Access token expired or invalid", 10: "Missing Meta permissions", 131026: "Message undeliverable",
    131047: "Customer-service window closed", 132001: "Template or language unavailable",
    132015: "Template paused", 132016: "Template disabled", 130429: "Meta throughput limit reached",
    131056: "Recipient rate limit reached",
  };
  return `${code && explanation[code] || "Meta rejected the request"} (HTTP ${status}${code ? `, code ${code}` : ""}).`;
}

async function graphRead(url: URL, token: string) {
  let response: Response;
  try {
    response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(8000), redirect: "error" });
  } catch {
    throw new ApiError("Meta is unavailable. Check the connection and try again.", 502);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(metaError(response.status, data), 502);
  return data;
}

const phoneList = z.object({
  data: z.array(z.object({ id: z.string(), display_phone_number: z.string().optional() })),
  paging: z.object({ cursors: z.object({ after: z.string().optional() }).optional(), next: z.string().optional() }).optional(),
});

export async function checkMetaConnection(connection: Parameters<typeof metaToken>[0]) {
  if (!process.env.WHATSAPP_APP_SECRET || !process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
    throw new ApiError("Configure the Meta app secret and webhook verify token on the CRM server.", 422);
  }
  const token = metaToken(connection);
  const url = graphUrl(`${connection.accountId}/phone_numbers`);
  url.searchParams.set("fields", "id,display_phone_number");
  url.searchParams.set("limit", "100");
  for (let page = 0; page < 10; page++) {
    const result = phoneList.parse(await graphRead(url, token));
    const phone = result.data.find(row => row.id === connection.phoneNumberId);
    if (phone) return phone.display_phone_number;
    if (!result.paging?.next || !result.paging.cursors?.after) break;
    url.searchParams.set("after", result.paging.cursors.after);
  }
  throw new ApiError("This phone ID is unavailable on the configured WhatsApp Business Account.", 422);
}

const templates = z.object({
  data: z.array(z.object({
    name: z.string(), language: z.string(), category: z.string(), status: z.string(),
    components: z.array(z.object({ type: z.string(), format: z.string().optional(), text: z.string().optional() })).optional(),
  })),
  paging: phoneList.shape.paging,
});

export async function fetchMetaTemplate(connection: WhatsAppConnection, name: string, language: string) {
  const token = metaToken(connection);
  const url = graphUrl(`${connection.accountId}/message_templates`);
  url.searchParams.set("name", name);
  url.searchParams.set("fields", "name,language,category,status,components");
  url.searchParams.set("limit", "100");
  for (let page = 0; page < 10; page++) {
    const result = templates.parse(await graphRead(url, token));
    const row = result.data.find(item => item.name === name && item.language === language);
    if (row) {
      const approvalState = row.status === "APPROVED" ? "APPROVED" : row.status === "PENDING" ? "PENDING" : "REJECTED";
      // The composer supports static templates. Register all statuses, but
      // prevent sends needing variable values, media headers or buttons.
      const isSendable = !!row.components?.some(component => component.type === "BODY" && component.text) &&
        row.components.every(component => ["BODY", "FOOTER", "HEADER"].includes(component.type) &&
          (!component.format || component.format === "TEXT") && !component.text?.includes("{{"));
      return { approvalState, category: row.category, isSendable,
        body: row.components?.find(component => component.type === "BODY")?.text ?? "" } as const;
    }
    if (!result.paging?.next || !result.paging.cursors?.after) break;
    url.searchParams.set("after", result.paging.cursors.after);
  }
  throw new ApiError("Meta has no template with this name and language.", 404);
}

export function metaMessagePayload(message: WhatsAppMessage) {
  const type = message.messageType.toLowerCase();
  const base = { messaging_product: "whatsapp", recipient_type: "individual", to: message.toPhone, type,
    biz_opaque_callback_data: message.id };
  switch (message.messageType) {
    case "TEXT": return { ...base, text: { body: message.body } };
    case "TEMPLATE": return { ...base, template: { name: message.templateName, language: { code: message.templateLanguage } } };
    case "IMAGE": return { ...base, image: { link: message.mediaUrl, caption: message.body || undefined } };
    case "DOCUMENT": return { ...base, document: { link: message.mediaUrl, caption: message.body || undefined, filename: message.mediaFilename || undefined } };
  }
}

const mediaMetadata = z.object({ url: z.string().url(), mime_type: z.string(), file_size: z.coerce.number().nonnegative().optional() });
export async function metaMedia(connection: WhatsAppConnection, mediaId: string) {
  if (!/^\d+$/.test(mediaId)) throw new ApiError("Attachment not found.", 404);
  const token = metaToken(connection);
  const metadataUrl = graphUrl(mediaId);
  metadataUrl.searchParams.set("phone_number_id", connection.phoneNumberId);
  const media = mediaMetadata.parse(await graphRead(metadataUrl, token));
  const url = new URL(media.url);
  const allowed = url.hostname === "lookaside.fbsbx.com" || url.hostname.endsWith(".fbcdn.net");
  if (url.protocol !== "https:" || !allowed || url.username || url.password || url.port) {
    throw new ApiError("Unexpected Meta attachment host.", 502);
  }
  const type = media.mime_type.split(";")[0].trim().toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(type)) {
    throw new ApiError("This attachment format cannot be previewed.", 415);
  }
  if (media.file_size && media.file_size > 100_000_000) throw new ApiError("Attachment exceeds the download limit.", 413);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(15000), redirect: "error" });
  if (!response.ok || !response.body) throw new ApiError("Meta attachment is unavailable.", 502);
  return { body: response.body, type };
}
