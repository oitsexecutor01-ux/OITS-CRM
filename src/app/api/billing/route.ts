import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { canAccessAdminPage } from "@/lib/admin-page-access-server";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";
import {
  billingInvoicesNoteId,
  calculateInvoiceTotals,
  createBillingInvoiceSchema,
  generateInvoiceNumber,
  parseBillingInvoices,
  type BillingCompanyInfo,
  type BillingInvoice,
} from "@/lib/billing";
import { prisma, systemPrisma } from "@/lib/prisma";

async function getCompanyHeader(organizationId: string): Promise<BillingCompanyInfo> {
  const [org, founder] = await Promise.all([
    systemPrisma.organization.findUnique({
      where: { id: organizationId },
      select: { name: true, phone: true, address: true },
    }),
    prisma.user.findFirst({
      where: {
        organizationId,
        isActive: true,
        OR: [{ isOwner: true }, { role: "FOUNDER_ADMIN" }],
      },
      orderBy: { createdAt: "asc" },
      select: { name: true, email: true },
    }),
  ]);
  return {
    name: org?.name || "Company",
    phone: org?.phone || "",
    address: org?.address || "",
    email: founder?.email || "",
    founderName: founder?.name || "",
  };
}

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!(await canAccessAdminPage(user, "billing"))) {
    return NextResponse.json({ error: "Billing access required." }, { status: 403 });
  }
  try {
    const orgId = user.organizationId;
    const [company, note, clients] = await Promise.all([
      getCompanyHeader(orgId),
      prisma.personalNote.findUnique({
        where: { id: billingInvoicesNoteId(orgId) },
        select: { content: true },
      }),
      prisma.client.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          company: {
            select: {
              name: true,
              contacts: { take: 1, select: { name: true, phone: true, email: true } },
            },
          },
        },
      }),
    ]);

    const bills = parseBillingInvoices(note?.content);
    return NextResponse.json(
      {
        company,
        bills,
        clients: clients.map((c) => {
          const contact = c.company?.contacts?.[0];
          return {
            id: c.id,
            name: c.company?.name || contact?.name || "Client",
            phone: contact?.phone || "",
            email: contact?.email || "",
          };
        }),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!(await canAccessAdminPage(user, "billing"))) {
    return NextResponse.json({ error: "Billing access required." }, { status: 403 });
  }
  try {
    const input = createBillingInvoiceSchema.parse(await request.json());
    const orgId = user.organizationId;
    const [company, note] = await Promise.all([
      getCompanyHeader(orgId),
      prisma.personalNote.findUnique({
        where: { id: billingInvoicesNoteId(orgId) },
        select: { content: true },
      }),
    ]);

    const existing = parseBillingInvoices(note?.content);
    const { subtotal, taxAmount, total } = calculateInvoiceTotals(input.items, input.taxPercent);
    const now = new Date();
    const bill: BillingInvoice = {
      id: randomUUID(),
      invoiceNumber: generateInvoiceNumber(existing.length, now),
      organizationId: orgId,
      companyName: company.name,
      companyPhone: company.phone,
      companyEmail: company.email,
      companyAddress: company.address,
      founderName: company.founderName,
      clientName: input.clientName,
      clientPhone: input.clientPhone,
      clientEmail: input.clientEmail,
      items: input.items,
      subtotal,
      taxPercent: input.taxPercent,
      taxAmount,
      total,
      notes: input.notes,
      status: input.status,
      createdById: user.id,
      createdByName: user.name,
      createdAt: now.toISOString(),
    };

    const next = [bill, ...existing];
    const noteId = billingInvoicesNoteId(orgId);
    await prisma.personalNote.upsert({
      where: { id: noteId },
      create: {
        id: noteId,
        organizationId: orgId,
        ownerId: user.id,
        title: "Billing Invoices",
        content: JSON.stringify(next),
      },
      update: {
        content: JSON.stringify(next),
      },
    });

    return NextResponse.json({ bill }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}

const patchSchema = z.object({
  id: z.string().trim().min(1),
  status: z.enum(["PAID", "UNPAID"]),
});

export async function PATCH(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!(await canAccessAdminPage(user, "billing"))) {
    return NextResponse.json({ error: "Billing access required." }, { status: 403 });
  }
  try {
    const input = patchSchema.parse(await request.json());
    const orgId = user.organizationId;
    const note = await prisma.personalNote.findUnique({
      where: { id: billingInvoicesNoteId(orgId) },
      select: { content: true },
    });
    const existing = parseBillingInvoices(note?.content);
    const next = existing.map((b) => (b.id === input.id ? { ...b, status: input.status } : b));
    await prisma.personalNote.upsert({
      where: { id: billingInvoicesNoteId(orgId) },
      create: {
        id: billingInvoicesNoteId(orgId),
        organizationId: orgId,
        ownerId: user.id,
        title: "Billing Invoices",
        content: JSON.stringify(next),
      },
      update: {
        content: JSON.stringify(next),
      },
    });
    return NextResponse.json({ bills: next });
  } catch (error) {
    return handleApiError(error);
  }
}
