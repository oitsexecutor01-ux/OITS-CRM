import { SignJWT, jwtVerify } from "jose";

export function realtimeKey() {
  const secret = process.env.REALTIME_SECRET;
  if (!secret || secret.length < 32) throw new Error("REALTIME_SECRET must contain at least 32 characters.");
  return new TextEncoder().encode(secret);
}

export function signRealtimeToken(userId: string) {
  return new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
    .setIssuer("oits-crm").setAudience("oits-realtime").setIssuedAt().setExpirationTime("5m").sign(realtimeKey());
}
export async function verifyRealtimeToken(token: string) {
  const { payload } = await jwtVerify(token, realtimeKey(), { algorithms: ["HS256"], issuer: "oits-crm", audience: "oits-realtime" });
  if (!payload.sub || !payload.exp) throw new Error("Invalid realtime token.");
  return { userId: payload.sub, expiresAt: payload.exp * 1000 };
}
