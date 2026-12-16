import { canDeleteAllClients, forbiddenResponse } from "@/lib/rbac";
import { withRealtime } from "@/lib/realtime/publish";
import { saveProfileContacts } from "@/lib/profile-contact";
import { crmReadScopes } from "@/lib/org-access";
import { distanceKm, hasCoordinates } from "@/lib/location";
import { z } from "zod";
import { createRecordReference } from "@/lib/record-reference";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { createClientSchema, normalizeCompanyName } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("clients:read");
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search")?.trim() || "";
    const status = searchParams.get("status")?.trim() || "";
    const industry = searchParams.get("industry")?.trim() || "";
    const city = searchParams.get("city")?.trim() || "";

    const nearbyRequested = ["latitude", "longitude", "radiusKm"].some((key) => searchParams.has(key));
    const nearby = nearbyRequested ? z.object({
      latitude: z.coerce.number().min(-90).max(90),
      longitude: z.coerce.number().min(-180).max(180),
      radiusKm: z.coerce.number().positive().max(20000),
    }).parse(Object.fromEntries(["latitude", "longitude", "radiusKm"].map((key) => [key, searchParams.get(key) || undefined]))) : null;
    const scope = await crmReadScopes(user);
    const where: Prisma.ClientWhereInput = scope.ownerIds ? { AND: [scope.client] } : {};
    if (status) where.status = status;
    if (industry) {
      where.company = { ...(where.company as object), industry: { contains: industry, mode: "insensitive" } };
    }
    if (city) {
      where.company = { ...(where.company as object), city: { equals: city, mode: "insensitive" } };
    }
    if (search) {
      where.OR = [
        { clientCode: { contains: search, mode: "insensitive" } },
        { service: { contains: search, mode: "insensitive" } },
        { acceptedQuoteRef: { contains: search, mode: "insensitive" } },
        { company: { name: { contains: search, mode: "insensitive" } } },
        { company: { city: { contains: search, mode: "insensitive" } } },
      ];
    }

    const clients = await prisma.client.findMany({
      where,
      orderBy: { convertedAt: "desc" },
      include: {
        company: {
          include: {
            assignedStaff: { select: { id: true, name: true } },
            contacts: {
              where: { company: scope.company },
              orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
              take: 3,
            },
            enquiries: {
              where: { ...scope.enquiry, stage: "WON" },
              select: { id: true, title: true },
            },
          },
        },
        sourceEnquiry: {
          where: scope.enquiry,
          select: { id: true, title: true, quotedAmount: true, currency: true },
        },
        convertedBy: { select: { id: true, name: true } },
        handoffs: {
          where: scope.handoff,
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            status: true,
            deliveryOwner: { select: { id: true, name: true } },
          },
        },
        _count: { select: { activities: { where: scope.activity } } },
      },
    });

    const results = clients.map((client) => ({ ...client, distanceKm: nearby && hasCoordinates(client.company) ? distanceKm(nearby, client.company) : null }))
      .filter((client) => !nearby || (client.distanceKm !== null && client.distanceKm <= nearby.radiusKm));
    if (nearby) results.sort((a, b) => a.distanceKm! - b.distanceKm!);
    return NextResponse.json({ clients: results });
  } catch (error) {
    return handleApiError(error);
  }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("clients:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = createClientSchema.parse(body);

    const scope = await crmReadScopes(user);
    const result = await prisma.$transaction(async (tx) => {
      let company = null;

      if (parsed.mode === "EXISTING_COMPANY") {
        if (!parsed.companyId) {
          throw new Error("COMPANY_REQUIRED");
        }
        company = await tx.company.findUnique({
          where: { id: parsed.companyId, AND: [scope.company] },
          include: { client: { where: scope.client }, contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] } },
        });
        if (!company) {
          throw new Error("COMPANY_NOT_FOUND");
        }
        if (company.client) {
          throw new Error(`ALREADY_CLIENT:${company.client.id}`);
        }
      } else {
        if (!parsed.companyName || parsed.companyName.trim().length < 2) {
          throw new Error("COMPANY_NAME_REQUIRED");
        }
        const normalizedName = normalizeCompanyName(parsed.companyName);
        const existingCompany = await tx.company.findFirst({
          where: { normalizedName, AND: [scope.company] },
          include: { client: { where: scope.client }, contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] } },
        });
        if (existingCompany) {
          if (existingCompany.client) {
            throw new Error(`ALREADY_CLIENT:${existingCompany.client.id}`);
          }
          // Reuse existing company to avoid duplicate company records
          company = existingCompany;
        } else {
          company = await tx.company.create({
            data: {
              name: parsed.companyName.trim(),
              normalizedName,
              industry: parsed.industry || null,
              city: parsed.city || null,
              assignedStaffId: user.id,
              tags: ["Client"],
            },
            include: { client: true, contacts: true },
          });
        }
      }

      if (parsed.location || parsed.website) {
        await tx.company.update({ where: { id: company.id }, data: { ...parsed.location, ...(parsed.website ? { website: parsed.website } : {}), ...(parsed.location ? { locationUpdatedById: user.id, locationUpdatedAt: new Date() } : {}) } });
      }
      const clientCode = createRecordReference("OITS");
      const { primary: scannedContact } = await saveProfileContacts(tx, company.id, parsed);
      const primaryContactId = scannedContact?.id || company.contacts[0]?.id || null;

      const client = await tx.client.create({
        data: {
          clientCode,
          companyId: company.id,
          service: parsed.service,
          agreedScope: parsed.agreedScope || null,
          acceptedQuoteRef: parsed.acceptedQuoteRef || null,
          quotedAmount: parsed.quotedAmount ?? null,
          kickoffDate: parsed.kickoffDate ? new Date(parsed.kickoffDate) : null,
          targetDeliveryDate: parsed.targetDeliveryDate
            ? new Date(parsed.targetDeliveryDate)
            : null,
          primaryContactId,
          preservedNotes: parsed.preservedNotes || null,
          convertedById: user.id,
        },
        include: {
          company: { select: { id: true, name: true } },
        },
      });

      await tx.activity.create({
        data: {
          type: "NOTE",
          summary: `Client profile ${client.clientCode} created for ${company.name}.`,
          outcome: `Service: ${client.service}`,
          staffId: user.id,
          companyId: company.id,
          clientId: client.id,
        },
      });

      return client;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 10000, timeout: 30000 });

    return NextResponse.json({ client: result }, { status: 201 });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "COMPANY_REQUIRED") {
        return NextResponse.json({ error: "Please select a company." }, { status: 400 });
      }
      if (error.message === "COMPANY_NOT_FOUND") {
        return NextResponse.json({ error: "Company not found." }, { status: 404 });
      }
      if (error.message === "COMPANY_NAME_REQUIRED") {
        return NextResponse.json({ error: "Company name is required." }, { status: 400 });
      }
      if (error.message.startsWith("ALREADY_CLIENT:")) {
        const existingClientId = error.message.split(":")[1];
        return NextResponse.json(
          {
            error: "This company is already registered as a client.",
            existingClientId,
          },
          { status: 409 }
        );
      }
    }
    return handleApiError(error);
  }
}

export const POST = withRealtime("clients", POSTHandler);

export const DELETE = withRealtime("clients", async (request: Request) => {
  const { user, errorResponse } = await requireAuth("clients:delete");
  if (errorResponse) return errorResponse;
  if (!canDeleteAllClients(user) || !user.organizationId) return forbiddenResponse();

  try {
    const body = await request.json().catch(() => null);
    if (body?.confirmation !== "DELETE ALL") {
      return NextResponse.json({ error: "Confirmation required." }, { status: 400 });
    }
    const { count } = await prisma.client.deleteMany({
      where: { organizationId: user.organizationId },
    });
    return NextResponse.json({ count });
  } catch (error) {
    return handleApiError(error);
  }
});
