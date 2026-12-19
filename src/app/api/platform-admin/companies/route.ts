import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { systemPrisma as db } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { handleApiError } from "@/lib/api-helpers";
import { computePaymentStatus, computeRenewalStatus, toIsoOrNull } from "@/lib/subscription-billing";

export async function GET(request: Request) {
  const denied = await requirePlatformAdmin(request);
  if (denied) return denied;
  try {
    const params = new URL(request.url).searchParams;
    const search = (params.get("search") || "").trim().slice(0, 200);
    const status = params.get("status");
    const requestedPage = Math.max(1, Math.min(100000, Number(params.get("page")) || 1));
    const where: Prisma.OrganizationWhereInput = {
      ...(search ? { OR: [{ name: { contains: search, mode: "insensitive" } }, { phone: { contains: search } }, { id: { contains: search } }] } : {}),
      ...(status === "active" ? { isSuspended: false } : status === "suspended" ? { isSuspended: true } : {}),
    };
    const [total, companyCount, suspendedCount, workerCount, ownerCount, activeWorkers, storage] = await Promise.all([
      db.organization.count({ where }), db.organization.count(), db.organization.count({ where: { isSuspended: true } }),
      db.user.count({ where: { archivedAt: null, isOwner: false } }), db.user.count({ where: { archivedAt: null, isOwner: true } }),
      db.user.count({ where: { archivedAt: null, isOwner: false, isActive: true } }),
      db.organization.aggregate({ _sum: { storageUsedBytes: true, storageLimitBytes: true } }),
    ]);
    const page = Math.min(Math.floor(requestedPage), Math.max(1, Math.ceil(total / 25)));
    const companies = await db.organization.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      skip: (page - 1) * 25,
      take: 25,
      select: {
        id: true,
        name: true,
        phone: true,
        address: true,
        createdAt: true,
        isSuspended: true,
        subscriptionPlan: true,
        subscriptionBillingPeriod: true,
        subscriptionStartDate: true,
        subscriptionEndDate: true,
        subscriptionSource: true,
        storageUsedBytes: true,
        storageLimitBytes: true,
      },
    });
    const ids = companies.map((c) => c.id);
    const [counts, owners, verifiedPayments] = ids.length
      ? await Promise.all([
          db.user.groupBy({ by: ["organizationId", "isOwner", "isActive"], where: { organizationId: { in: ids }, archivedAt: null }, _count: { _all: true } }),
          db.user.findMany({ where: { organizationId: { in: ids }, archivedAt: null, isOwner: true }, select: { organizationId: true, name: true, email: true }, orderBy: { createdAt: "asc" } }),
          db.subscriptionPayment
            ? db.subscriptionPayment.findMany({
                where: { organizationId: { in: ids }, verified: true },
                orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }],
                select: {
                  id: true,
                  organizationId: true,
                  plan: true,
                  billingPeriod: true,
                  amountPaise: true,
                  currency: true,
                  status: true,
                  verified: true,
                  provider: true,
                  orderId: true,
                  paymentId: true,
                  invoiceRef: true,
                  periodStart: true,
                  periodEnd: true,
                  verifiedAt: true,
                  createdAt: true,
                },
              })
            : Promise.resolve([]),
        ])
      : [[], [], []];
    const now = new Date();
    return NextResponse.json(
      {
        summary: {
          companies: companyCount,
          suspended: suspendedCount,
          workers: workerCount,
          owners: ownerCount,
          activeWorkers,
          storageUsedBytes: String(storage._sum.storageUsedBytes || 0),
          storageLimitBytes: String(storage._sum.storageLimitBytes || 0),
        },
        companies: companies.map((company) => {
          const groups = counts.filter((c) => c.organizationId === company.id);
          const companyPayments = verifiedPayments.filter((p) => p.organizationId === company.id);
          const payment = computePaymentStatus({
            plan: company.subscriptionPlan,
            subscriptionEndDate: company.subscriptionEndDate,
            payments: companyPayments,
            now,
          });
          const renewal = computeRenewalStatus({
            plan: company.subscriptionPlan,
            subscriptionEndDate: company.subscriptionEndDate,
            now,
          });
          return {
            ...company,
            subscriptionBillingPeriod: company.subscriptionBillingPeriod ?? null,
            subscriptionStartDate: toIsoOrNull(company.subscriptionStartDate),
            subscriptionEndDate: toIsoOrNull(company.subscriptionEndDate),
            subscriptionSource: company.subscriptionSource ?? "DEFAULT",
            paymentStatus: payment.status,
            paymentStatusLabel: payment.label,
            latestInvoiceRef: payment.invoiceRef,
            renewalStatus: renewal.status,
            renewalLabel: renewal.label,
            daysUntilRenewal: renewal.daysRemaining,
            storageUsedBytes: String(company.storageUsedBytes),
            storageLimitBytes: String(company.storageLimitBytes),
            workers: groups.filter((c) => !c.isOwner).reduce((n, c) => n + c._count._all, 0),
            activeWorkers: groups.filter((c) => !c.isOwner && c.isActive).reduce((n, c) => n + c._count._all, 0),
            owners: owners.filter((o) => o.organizationId === company.id).map(({ name, email }) => ({ name, email })),
          };
        }),
        total,
        page,
        pageSize: 25,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
