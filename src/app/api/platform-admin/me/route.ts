import { getPlatformAdmin } from "@/lib/platform-admin-auth";
export async function GET() {
  const admin = await getPlatformAdmin();
  return admin ? Response.json(admin, { headers: { "Cache-Control": "no-store" } }) : Response.json({ error: "Sign in required." }, { status: 401 });
}
