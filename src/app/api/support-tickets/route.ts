import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { prisma } from "@/lib/prisma";
import { permittedMutationOrigin } from "@/lib/split-hosting";
import { supportTicketSchema } from "@/lib/support-tickets";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const tickets = await prisma.supportTicket.findMany({
      where: { createdById: user.id },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, category: true, subject: true, message: true, createdAt: true, viewedAt: true },
    });
    return NextResponse.json({ tickets }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!permittedMutationOrigin(request)) return NextResponse.json({ error: "Request origin is not allowed." }, { status: 403 });
  try {
    const raw = await request.text();
    if (raw.length > 7000) return NextResponse.json({ error: "Ticket is too long." }, { status: 413 });
    const parsed = supportTicketSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid ticket." }, { status: 400 });
    const ticket = await prisma.supportTicket.create({
      data: { ...parsed.data, createdById: user.id, organizationId: user.organizationId },
      select: { id: true, category: true, subject: true, message: true, createdAt: true, viewedAt: true },
    });
    return NextResponse.json({ ticket }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}
