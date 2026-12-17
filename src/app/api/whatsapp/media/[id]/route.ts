import { ApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { inboxRoute, type InboxParams } from "@/lib/whatsapp/context";
import { metaMedia } from "@/lib/whatsapp/meta";

export const GET = inboxRoute(async (user, _request, context: InboxParams) => {
  const { id } = await context.params;
  const message = await prisma.whatsAppMessage.findUnique({
    where: { id, organizationId: user.organizationId, direction: "INBOUND" },
    select: { providerMediaId: true, connection: true, mediaFilename: true },
  });
  if (!message?.providerMediaId || message.connection?.provider !== "META_CLOUD") throw new ApiError("Attachment not found.", 404);
  const { body, type } = await metaMedia(message.connection, message.providerMediaId);
  const extension = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[type];
  const filename = (message.mediaFilename || `attachment.${extension}`).replace(/[^a-zA-Z0-9._-]/g, "_");
  return new Response(body, { headers: {
    "Content-Type": type, "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox",
  } });
});
