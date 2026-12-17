import type { WhatsAppConnection } from "@prisma/client";
import { ApiError } from "../api-helpers";
import { prisma } from "../prisma";
import { audit, inboxTransaction, publicConnection } from "./context";
import { checkMetaConnection, metaRegistration } from "./meta";

export async function changeConnection(organizationId: string, userId: string, id: string,
  action: "check" | "reconnect" | "disconnect") {
  const current = await prisma.whatsAppConnection.findUnique({ where: { id, organizationId } });
  if (!current) throw new ApiError("Connection not found.", 404);
  let changes: Partial<WhatsAppConnection> = {};
  if (action === "disconnect") {
    changes = { connectionState: "DISCONNECTED", healthStatus: "OFFLINE", lastError: null };
  } else {
    try {
      if (current.provider === "TWILIO") throw new ApiError("This connection uses an unsupported transport.", 422);
      if (current.provider === "META_CLOUD") {
        const registered = metaRegistration(organizationId, current.accountId, current.phoneNumberId);
        changes.secretRef = registered.secretRef;
        changes.verifyTokenRef = registered.verifyTokenRef ?? null;
        const displayPhone = await checkMetaConnection({ ...current, secretRef: registered.secretRef });
        if (displayPhone) changes.displayPhone = displayPhone;
      }
      changes = { ...changes, connectionState: action === "reconnect" ? "CONNECTED" : current.connectionState,
        healthStatus: "HEALTHY", lastError: null };
    } catch (error) {
      changes = { connectionState: current.connectionState === "DISCONNECTED" ? "DISCONNECTED" : "ERROR",
        healthStatus: "ERROR", lastError: error instanceof ApiError ? error.message : "Meta returned an unexpected connection response." };
    }
  }

  return inboxTransaction(organizationId, async tx => {
    const latest = await tx.whatsAppConnection.findUniqueOrThrow({ where: { id, organizationId } });
    // Ignore webhook timestamp updates, but never overwrite a concurrent admin action.
    if (action !== "disconnect" && latest.updatedAt.getTime() !== current.updatedAt.getTime()) {
      throw new ApiError("This connection changed during the check. Refresh and try again.", 409);
    }
    const result = await tx.whatsAppConnection.update({ where: { id, organizationId }, data: {
      updatedAt: new Date(Math.max(Date.now(), latest.updatedAt.getTime() + 1)),
      connectionState: changes.connectionState, healthStatus: changes.healthStatus, lastError: changes.lastError,
      secretRef: changes.secretRef, verifyTokenRef: changes.verifyTokenRef, displayPhone: changes.displayPhone,
    }, select: publicConnection });
    if (action === "disconnect") {
      await tx.whatsAppMessage.updateMany({
        where: { organizationId, connectionId: id, status: "QUEUED", dispatchStartedAt: null },
        data: { status: "FAILED", errorMessage: "The workspace disconnected WhatsApp before sending." },
      });
    }
    await audit(tx, organizationId, `CONNECTION_${action.toUpperCase()}`,
      { connectionId: id, state: result.connectionState, healthStatus: result.healthStatus }, null, userId);
    return result;
  });
}
