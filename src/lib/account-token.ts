import { createHash } from "node:crypto";
import { systemPrisma } from "./prisma";
import { ApiError } from "./api-helpers";
import { signSessionToken } from "./auth";

type AccountTokenKind = "VERIFY" | "INVITE" | "RESET_PASSWORD";
export async function redeemAccountToken(token: string, kind: AccountTokenKind | AccountTokenKind[], passwordHash?: string, signIn = false) {
  return systemPrisma.$transaction(async tx => {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const record = await tx.accountToken.findUnique({ where: { tokenHash } });
    const kinds = Array.isArray(kind) ? kind : [kind];
    if (!record || !kinds.includes(record.kind as AccountTokenKind) || record.expiresAt <= new Date()) throw new ApiError("This link has expired or was already used.", 400);
    if (record.kind !== "VERIFY" && !passwordHash) throw new ApiError("Set your password before continuing.");
    const claimed = await tx.accountToken.deleteMany({ where: { id: record.id, tokenHash, expiresAt: { gt: new Date() } } });
    if (!claimed.count) throw new ApiError("This link was already used.", 409);
    const user = await tx.user.findFirst({ where: {
      id: record.userId, organizationId: record.organizationId, archivedAt: null,
      // An old reset link must not re-enable a subsequently disabled account.
      ...(record.kind === "RESET_PASSWORD" ? { isActive: true } : {}),
    } });
    if (!user) throw new ApiError("Account is inactive or no longer available. Ask your company owner for help.", 404);
    const updated = await tx.user.update({ where: { id: user.id, organizationId: record.organizationId, archivedAt: null },
      data: { isActive: true, ...(passwordHash ? { passwordHash } : {}) },
      select: { id: true, name: true, email: true, role: true, organizationId: true, isActive: true },
    });
    // Signing happens before commit: token/password changes roll back together
    // if the session cannot be created. Never return a password hash.
    const sessionToken = signIn ? await signSessionToken({ sub: updated.id, name: updated.name, email: updated.email, role: updated.role }) : null;
    return { user: { id: updated.id, name: updated.name, email: updated.email, role: updated.role }, sessionToken };
  });
}
