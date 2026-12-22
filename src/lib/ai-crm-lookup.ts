import { prisma } from "./prisma";
import { crmReadScopes } from "./org-access";
import type { OrgAccount } from "./organization";
import { hasUserPermission } from "./rbac";

const STOP_WORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "in", "on", "at", "of", "to", "for", "by", "from", "with", "and", "or",
  "me", "my", "our", "all", "any", "this", "that", "who", "what", "where", "which", "whose", "about", "please",
  "show", "give", "get", "find", "list", "search", "fetch", "tell", "check", "look", "lookup", "help", "import",
  "detail", "details", "full", "info", "information", "data", "record", "records", "profile",
  "client", "clients", "company", "companies", "contact", "contacts", "lead", "leads", "enquiry", "enquiries",
  "number", "phone", "mobile", "whatsapp", "email", "category", "categories", "industry", "industries", "name",
  "la", "da", "pa", "bro", "kudu", "kudunga", "sollu", "sollunga", "iruku", "irukku", "yaar", "enna", "edhu", "inga", "andha", "indha",
]);

function extractSearchTerms(question: string): { phoneDigits: string | null; terms: string[] } {
  const phoneMatch = question.match(/(?:\+?\d[\d\s\-()]{5,}\d)/);
  const rawDigits = phoneMatch ? phoneMatch[0].replace(/\D/g, "") : "";
  const phoneDigits = rawDigits.length >= 6 ? rawDigits.slice(-10) : null;

  const cleaned = question
    .replace(/(?:\+?\d[\d\s\-()]{5,}\d)/g, " ")
    .replace(/[^\p{L}\p{N}\s&-]/gu, " ")
    .toLowerCase();

  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  // Keep unique terms, prioritizing longer meaningful tokens (max 4 to keep queries fast).
  const terms = [...new Set(tokens)].slice(0, 4);
  return { phoneDigits, terms };
}

export async function aiCrmLookup(user: OrgAccount, question: string) {
  const { phoneDigits, terms } = extractSearchTerms(question);
  if (!phoneDigits && terms.length === 0) return null;

  const scope = await crmReadScopes(user);
  const canCompanies = hasUserPermission(user, "companies:read");
  const canContacts = hasUserPermission(user, "contacts:read");
  const canLeads = hasUserPermission(user, "leads:read");
  const canEnquiries = hasUserPermission(user, "enquiries:read");
  const canClients = hasUserPermission(user, "clients:read");

  if (!canCompanies && !canContacts && !canLeads && !canEnquiries && !canClients) {
    return null;
  }

  const shortPhone = phoneDigits && phoneDigits.length >= 7 ? phoneDigits.slice(-7) : phoneDigits;

  const [companies, contacts, leads, enquiries, clients] = await Promise.all([
    canCompanies
      ? prisma.company.findMany({
          where: {
            AND: [
              scope.company,
              {
                OR: [
                  ...(shortPhone
                    ? [
                        { contacts: { some: { phone: { contains: shortPhone } } } },
                        { contacts: { some: { whatsappNumber: { contains: shortPhone } } } },
                      ]
                    : []),
                  ...terms.flatMap((term) => [
                    { name: { contains: term, mode: "insensitive" as const } },
                    { industry: { contains: term, mode: "insensitive" as const } },
                    { city: { contains: term, mode: "insensitive" as const } },
                  ]),
                ],
              },
            ],
          },
          select: {
            id: true,
            name: true,
            industry: true,
            city: true,
            contacts: {
              take: 3,
              select: { name: true, phone: true, whatsappNumber: true, email: true, jobTitle: true },
            },
            enquiries: {
              take: 3,
              orderBy: { createdAt: "desc" },
              select: { title: true, stage: true, quotedAmount: true },
            },
            followUps: {
              take: 3,
              orderBy: { dueAt: "desc" },
              select: { title: true, status: true, dueAt: true },
            },
          },
          take: 10,
        })
      : Promise.resolve([]),
    canContacts
      ? prisma.contact.findMany({
          where: {
            AND: [
              { company: scope.company },
              {
                OR: [
                  ...(shortPhone
                    ? [
                        { phone: { contains: shortPhone } },
                        { whatsappNumber: { contains: shortPhone } },
                      ]
                    : []),
                  ...terms.flatMap((term) => [
                    { name: { contains: term, mode: "insensitive" as const } },
                    { email: { contains: term, mode: "insensitive" as const } },
                    { jobTitle: { contains: term, mode: "insensitive" as const } },
                    { company: { name: { contains: term, mode: "insensitive" as const } } },
                    { company: { industry: { contains: term, mode: "insensitive" as const } } },
                  ]),
                ],
              },
            ],
          },
          select: {
            id: true,
            name: true,
            jobTitle: true,
            phone: true,
            whatsappNumber: true,
            email: true,
            company: { select: { name: true, industry: true, city: true } },
          },
          take: 10,
        })
      : Promise.resolve([]),
    canLeads
      ? prisma.lead.findMany({
          where: {
            AND: [
              scope.lead,
              {
                OR: [
                  ...(shortPhone
                    ? [
                        { phone: { contains: shortPhone } },
                        { whatsappNumber: { contains: shortPhone } },
                      ]
                    : []),
                  ...terms.flatMap((term) => [
                    { companyName: { contains: term, mode: "insensitive" as const } },
                    { contactName: { contains: term, mode: "insensitive" as const } },
                    { industry: { contains: term, mode: "insensitive" as const } },
                    { city: { contains: term, mode: "insensitive" as const } },
                    { source: { contains: term, mode: "insensitive" as const } },
                  ]),
                ],
              },
            ],
          },
          select: {
            id: true,
            companyName: true,
            contactName: true,
            phone: true,
            whatsappNumber: true,
            email: true,
            industry: true,
            city: true,
            source: true,
            status: true,
            assignedStaff: { select: { name: true } },
          },
          take: 10,
        })
      : Promise.resolve([]),
    canEnquiries
      ? prisma.enquiry.findMany({
          where: {
            AND: [
              scope.enquiry,
              {
                OR: [
                  ...(shortPhone
                    ? [
                        { company: { contacts: { some: { phone: { contains: shortPhone } } } } },
                      ]
                    : []),
                  ...terms.flatMap((term) => [
                    { title: { contains: term, mode: "insensitive" as const } },
                    { company: { name: { contains: term, mode: "insensitive" as const } } },
                    { company: { industry: { contains: term, mode: "insensitive" as const } } },
                  ]),
                ],
              },
            ],
          },
          select: {
            id: true,
            title: true,
            stage: true,
            quotedAmount: true,
            owner: { select: { name: true } },
            company: { select: { name: true, industry: true, city: true } },
          },
          take: 10,
        })
      : Promise.resolve([]),
    canClients
      ? prisma.client.findMany({
          where: {
            AND: [
              scope.client,
              {
                OR: [
                  ...(shortPhone
                    ? [
                        { company: { contacts: { some: { phone: { contains: shortPhone } } } } },
                      ]
                    : []),
                  ...terms.flatMap((term) => [
                    { company: { name: { contains: term, mode: "insensitive" as const } } },
                    { company: { industry: { contains: term, mode: "insensitive" as const } } },
                    { company: { city: { contains: term, mode: "insensitive" as const } } },
                  ]),
                ],
              },
            ],
          },
          select: {
            id: true,
            status: true,
            company: {
              select: {
                name: true,
                industry: true,
                city: true,
                contacts: { take: 2, select: { name: true, phone: true, email: true } },
              },
            },
          },
          take: 10,
        })
      : Promise.resolve([]),
  ]);

  const totalMatches =
    companies.length + contacts.length + leads.length + enquiries.length + clients.length;
  if (totalMatches === 0) return null;

  return {
    searchedPhone: phoneDigits,
    searchedTerms: terms,
    note: "Up to 10 matches per category, strictly scoped to your authorized CRM access.",
    companies: companies.map((c) => ({
      name: c.name,
      industry: c.industry,
      city: c.city,
      contacts: c.contacts,
      recentEnquiries: c.enquiries.map((e) => ({
        title: e.title,
        stage: e.stage,
        quotedAmount: e.quotedAmount ? Number(e.quotedAmount) : null,
      })),
      recentFollowUps: c.followUps.map((f) => ({
        title: f.title,
        status: f.status,
        dueAt: f.dueAt.toISOString(),
      })),
    })),
    contacts: contacts.map((c) => ({
      name: c.name,
      jobTitle: c.jobTitle,
      phone: c.phone,
      whatsappNumber: c.whatsappNumber,
      email: c.email,
      company: c.company.name,
      industry: c.company.industry,
      city: c.company.city,
    })),
    leads: leads.map((l) => ({
      companyName: l.companyName,
      contactName: l.contactName,
      phone: l.phone,
      whatsappNumber: l.whatsappNumber,
      email: l.email,
      industry: l.industry,
      city: l.city,
      source: l.source,
      status: l.status,
      owner: l.assignedStaff?.name ?? "Unassigned",
    })),
    enquiries: enquiries.map((e) => ({
      title: e.title,
      company: e.company.name,
      industry: e.company.industry,
      stage: e.stage,
      quotedAmount: e.quotedAmount ? Number(e.quotedAmount) : null,
      owner: e.owner?.name ?? "Unassigned",
    })),
    clients: clients.map((cl) => ({
      company: cl.company.name,
      industry: cl.company.industry,
      city: cl.company.city,
      status: cl.status,
      contacts: cl.company.contacts,
    })),
  };
}
