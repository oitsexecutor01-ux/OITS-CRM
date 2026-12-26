import { NextResponse } from "next/server";
import { z } from "zod";
import { systemPrisma as db } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const denied = await requirePlatformAdmin(request);
  if (denied) return denied;
  try {
    const summaryOnly = new URL(request.url).searchParams.get("summary") === "1";
    const unread = await db.supportTicket.count({ where: { viewedAt: null } });
    if (summaryOnly) return NextResponse.json({ unread }, { headers: { "Cache-Control": "private, no-store" } });
    const requestedPage = Number(new URL(request.url).searchParams.get("page") || "1");
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 100000 ? requestedPage : 1;
    const [total, tickets] = await Promise.all([db.supportTicket.count(), db.supportTicket.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 100, take: 100,
      include: {
        organization: { select: { name: true } },
        createdBy: { select: { name: true, email: true } },
      },
    })]);
    return NextResponse.json({ unread, total, page, tickets }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

export async function PATCH(request: Request) {
  const denied = await requirePlatformAdmin(request);
  if (denied) return denied;
  try {
    const body = z.object({ id: z.string().min(1) }).parse(await request.json());
    const result = await db.supportTicket.updateMany({ where: { id: body.id, viewedAt: null }, data: { viewedAt: new Date() } });
    if (!result.count && !await db.supportTicket.findUnique({ where: { id: body.id }, select: { id: true } })) {
      return NextResponse.json({ error: "Ticket not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) { return handleApiError(error); }
}
