import { crmReadScopes } from "@/lib/org-access";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { hasImportRowData, importRowSchema, normalizeCompanyName, normalizePhone } from "@/lib/validators";
import { handleApiError } from "@/lib/api-helpers";

const checkSchema = z.object({
  rows: z.array(importRowSchema).min(1).max(2000),
});

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth("imports:write");
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const parsed = checkSchema.parse(body);

    const scope = await crmReadScopes(user);
    const [companies, contacts, leads] = await Promise.all([
      prisma.company.findMany({
        where: scope.company,
        select: { id: true, name: true, normalizedName: true, city: true },
      }),
      prisma.contact.findMany({
        where: { company: scope.company },
        select: {
          id: true,
          name: true,
          phone: true,
          whatsappNumber: true,
          email: true,
          companyId: true,
        },
      }),
      prisma.lead.findMany({
        where: scope.lead,
        select: { id: true, companyName: true, phone: true, email: true },
      }),
    ]);

    const companyByNorm = new Map(companies.map((c) => [c.normalizedName, c]));
    const contactByPhone = new Map<string, (typeof contacts)[number]>();
    const contactByEmail = new Map<string, (typeof contacts)[number]>();
    for (const c of contacts) {
      const p1 = normalizePhone(c.phone);
      const p2 = normalizePhone(c.whatsappNumber);
      if (p1) contactByPhone.set(p1, c);
      if (p2) contactByPhone.set(p2, c);
      if (c.email) contactByEmail.set(c.email.trim().toLowerCase(), c);
    }

    const leadByPhone = new Map<string, (typeof leads)[number]>();
    const leadByEmail = new Map<string, (typeof leads)[number]>();
    for (const l of leads) {
      const p = normalizePhone(l.phone);
      if (p) leadByPhone.set(p, l);
      if (l.email) leadByEmail.set(l.email.trim().toLowerCase(), l);
    }

    const analyzed = parsed.rows.map((row) => {
      const validationErrors: string[] = [];
      if (!hasImportRowData(row)) {
        validationErrors.push("This row has no data.");
      }
      if (row.companyName && row.companyName.trim().length < 2) {
        validationErrors.push("Company Name must have at least 2 characters when provided.");
      }
      if (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) {
        validationErrors.push("Invalid email format.");
      }

      const nameKey = normalizeCompanyName(row.companyName);
      const normName = user.orgRole ? `sheet:${user.id}:${nameKey}` : nameKey;
      const normPhone = normalizePhone(row.phone);
      const normEmail = row.email ? row.email.trim().toLowerCase() : "";

      const matchedCompany = nameKey ? companyByNorm.get(normName) : undefined;
      const matchedContactPhone = normPhone ? contactByPhone.get(normPhone) : undefined;
      const matchedContactEmail = normEmail ? contactByEmail.get(normEmail) : undefined;
      const matchedLeadPhone = normPhone ? leadByPhone.get(normPhone) : undefined;
      const matchedLeadEmail = normEmail ? leadByEmail.get(normEmail) : undefined;

      const duplicateReasons: string[] = [];
      if (matchedContactPhone) duplicateReasons.push(`Phone matches contact "${matchedContactPhone.name}"`);
      if (matchedContactEmail) duplicateReasons.push(`Email matches contact "${matchedContactEmail.name}"`);
      if (matchedLeadPhone) duplicateReasons.push(`Phone matches lead "${matchedLeadPhone.companyName}"`);
      if (matchedLeadEmail) duplicateReasons.push(`Email matches lead "${matchedLeadEmail.companyName}"`);
      if (matchedCompany) duplicateReasons.push(`Company name matches "${matchedCompany.name}"`);

      const hasDuplicate = duplicateReasons.length > 0;
      const matchedContact = matchedContactPhone || matchedContactEmail;

      const recommendedAction: "ADD" | "UPDATE" | "SKIP" | "REJECT" =
        validationErrors.length > 0
          ? "REJECT"
          : hasDuplicate
          ? "SKIP"
          : "ADD";

      return {
        ...row,
        validationErrors,
        hasDuplicate,
        duplicateReasons,
        matchedCompanyId: matchedCompany?.id || matchedContact?.companyId || null,
        matchedContactId: matchedContact?.id || null,
        action: row.action || recommendedAction,
      };
    });

    return NextResponse.json({ rows: analyzed });
  } catch (error) {
    return handleApiError(error);
  }
}
