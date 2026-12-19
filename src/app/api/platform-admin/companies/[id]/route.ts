import { NextResponse } from "next/server";
import { systemPrisma as db } from "@/lib/prisma";
import { getPlatformAdmin, requirePlatformAdmin } from "@/lib/platform-admin-auth";
import { handleApiError } from "@/lib/api-helpers";
import {
  computePaymentStatus,
  computeRenewalStatus,
  hasSubscriptionPatchFields,
  parseDateInput,
  platformCompanyPatchSchema,
  snapshotSubscription,
  toIsoOrNull,
} from "@/lib/subscription-billing";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const denied = await requirePlatformAdmin(request);
  if (denied) return denied;
  try {
    const { id } = await context.params;
    const company = await db.organization.findUnique({
      where: { id },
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
        disabledModules: true,
      },
    });
    if (!company) return NextResponse.json({ error: "Company not found." }, { status: 404 });

    const params = new URL(request.url).searchParams;
    const search = (params.get("search") || "").trim().slice(0, 200);
    const where = {
      organizationId: id,
      archivedAt: null,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { email: { contains: search, mode: "insensitive" as const } },
              { roleTitle: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [total, payments, auditLogs] = await Promise.all([
      db.user.count({ where }),
      db.subscriptionPayment
        ? db.subscriptionPayment.findMany({
            where: { organizationId: id },
            orderBy: [{ createdAt: "desc" }],
            take: 50,
            select: {
              id: true,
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
      db.subscriptionAuditLog
        ? db.subscriptionAuditLog.findMany({
            where: { organizationId: id },
            orderBy: [{ createdAt: "desc" }],
            take: 50,
            select: {
              id: true,
              changeSource: true,
              actorType: true,
              actorEmail: true,
              actorId: true,
              fieldChanged: true,
              oldValue: true,
              newValue: true,
              reason: true,
              paymentId: true,
              createdAt: true,
            },
          })
        : Promise.resolve([]),
    ]);

    const page = Math.min(Math.max(1, Math.floor(Number(params.get("page")) || 1)), Math.max(1, Math.ceil(total / 50)));
    const members = await db.user.findMany({
      where,
      orderBy: [{ isOwner: "desc" }, { createdAt: "asc" }, { id: "asc" }],
      skip: (page - 1) * 50,
      take: 50,
      select: {
        id: true,
        name: true,
        email: true,
        roleTitle: true,
        role: true,
        departmentName: true,
        department: true,
        isOwner: true,
        isActive: true,
        createdAt: true,
      },
    });

    const now = new Date();
    const paymentStatus = computePaymentStatus({
      plan: company.subscriptionPlan,
      subscriptionEndDate: company.subscriptionEndDate,
      payments,
      now,
    });
    const renewalStatus = computeRenewalStatus({
      plan: company.subscriptionPlan,
      subscriptionEndDate: company.subscriptionEndDate,
      now,
    });

    return NextResponse.json(
      {
        company: {
          ...company,
          subscriptionBillingPeriod: company.subscriptionBillingPeriod ?? null,
          subscriptionStartDate: toIsoOrNull(company.subscriptionStartDate),
          subscriptionEndDate: toIsoOrNull(company.subscriptionEndDate),
          subscriptionSource: company.subscriptionSource ?? "DEFAULT",
        },
        billing: {
          paymentStatus: paymentStatus.status,
          paymentStatusLabel: paymentStatus.label,
          latestInvoiceRef: paymentStatus.invoiceRef,
          latestVerifiedPayment: paymentStatus.latestVerifiedPayment
            ? {
                ...paymentStatus.latestVerifiedPayment,
                periodStart: toIsoOrNull(paymentStatus.latestVerifiedPayment.periodStart),
                periodEnd: toIsoOrNull(paymentStatus.latestVerifiedPayment.periodEnd),
                verifiedAt: toIsoOrNull(paymentStatus.latestVerifiedPayment.verifiedAt),
                createdAt: toIsoOrNull(paymentStatus.latestVerifiedPayment.createdAt),
              }
            : null,
          renewalStatus: renewalStatus.status,
          renewalLabel: renewalStatus.label,
          daysUntilRenewal: renewalStatus.daysRemaining,
          isAdminOverride: (company.subscriptionSource ?? "DEFAULT") === "ADMIN_OVERRIDE",
        },
        payments: payments.map((p) => ({
          ...p,
          periodStart: toIsoOrNull(p.periodStart),
          periodEnd: toIsoOrNull(p.periodEnd),
          verifiedAt: toIsoOrNull(p.verifiedAt),
          createdAt: toIsoOrNull(p.createdAt),
        })),
        auditLogs: auditLogs.map((log) => ({
          ...log,
          createdAt: toIsoOrNull(log.createdAt),
        })),
        members,
        total,
        page,
        pageSize: 50,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PATCH(request: Request, context: Context) {
  const denied = await requirePlatformAdmin(request);
  if (denied) return denied;
  try {
    const admin = await getPlatformAdmin(request);
    const { id } = await context.params;
    const parsed = platformCompanyPatchSchema.parse(await request.json());
    const {
      isSuspended,
      disabledModules,
      subscriptionPlan,
      subscriptionBillingPeriod,
      subscriptionStartDate,
      subscriptionEndDate,
      reason,
    } = parsed;

    const wantsSubscriptionChange = hasSubscriptionPatchFields(parsed);

    if (!wantsSubscriptionChange) {
      const result = await db.organization.updateMany({
        where: { id },
        data: {
          ...(isSuspended !== undefined ? { isSuspended } : {}),
          ...(disabledModules ? { disabledModules: [...new Set(disabledModules)] } : {}),
        },
      });
      if (!result.count) return NextResponse.json({ error: "Company not found." }, { status: 404 });
      return NextResponse.json(
        { success: true, isSuspended, disabledModules },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const trimmedReason = (reason ?? "").trim();
    if (trimmedReason.length < 3) {
      return NextResponse.json(
        { error: "Please provide a reason (at least 3 characters) for subscription or billing changes." },
        { status: 400 }
      );
    }

    const parsedStart = parseDateInput(subscriptionStartDate);
    const parsedEnd = parseDateInput(subscriptionEndDate);

    const outcome = await db.$transaction(async (tx) => {
      const current = await tx.organization.findUnique({
        where: { id },
        select: {
          id: true,
          isSuspended: true,
          disabledModules: true,
          subscriptionPlan: true,
          subscriptionBillingPeriod: true,
          subscriptionStartDate: true,
          subscriptionEndDate: true,
          subscriptionSource: true,
        },
      });
      if (!current) return { notFound: true as const };

      const nextPlan = subscriptionPlan ?? current.subscriptionPlan;
      const nextPeriod =
        subscriptionBillingPeriod !== undefined ? subscriptionBillingPeriod : current.subscriptionBillingPeriod;
      const nextStart = parsedStart !== undefined ? parsedStart : current.subscriptionStartDate;
      const nextEnd = parsedEnd !== undefined ? parsedEnd : current.subscriptionEndDate;

      if (nextStart && nextEnd && nextEnd.getTime() < nextStart.getTime()) {
        return { invalidDates: true as const };
      }

      const oldSnap = snapshotSubscription(current);
      const newSnap = snapshotSubscription({
        subscriptionPlan: nextPlan,
        subscriptionBillingPeriod: nextPeriod,
        subscriptionStartDate: nextStart,
        subscriptionEndDate: nextEnd,
        subscriptionSource: "ADMIN_OVERRIDE",
      });

      const subscriptionFieldsChanged =
        oldSnap.subscriptionPlan !== newSnap.subscriptionPlan ||
        oldSnap.subscriptionBillingPeriod !== newSnap.subscriptionBillingPeriod ||
        oldSnap.subscriptionStartDate !== newSnap.subscriptionStartDate ||
        oldSnap.subscriptionEndDate !== newSnap.subscriptionEndDate;

      await tx.organization.update({
        where: { id },
        data: {
          ...(isSuspended !== undefined ? { isSuspended } : {}),
          ...(disabledModules ? { disabledModules: [...new Set(disabledModules)] } : {}),
          ...(subscriptionFieldsChanged
            ? {
                subscriptionPlan: nextPlan,
                subscriptionBillingPeriod: nextPeriod,
                subscriptionStartDate: nextStart,
                subscriptionEndDate: nextEnd,
                subscriptionSource: "ADMIN_OVERRIDE",
              }
            : {}),
        },
      });

      let auditLog = null;
      if (subscriptionFieldsChanged) {
        const changedFields: string[] = [];
        if (oldSnap.subscriptionPlan !== newSnap.subscriptionPlan) changedFields.push("subscriptionPlan");
        if (oldSnap.subscriptionBillingPeriod !== newSnap.subscriptionBillingPeriod)
          changedFields.push("subscriptionBillingPeriod");
        if (oldSnap.subscriptionStartDate !== newSnap.subscriptionStartDate)
          changedFields.push("subscriptionStartDate");
        if (oldSnap.subscriptionEndDate !== newSnap.subscriptionEndDate)
          changedFields.push("subscriptionEndDate");

        auditLog = await tx.subscriptionAuditLog.create({
          data: {
            organizationId: id,
            changeSource: "ADMIN_OVERRIDE",
            actorType: "PLATFORM_ADMIN",
            actorEmail: admin?.email || "platform-admin",
            fieldChanged: changedFields.join(","),
            oldValue: JSON.stringify(oldSnap),
            newValue: JSON.stringify(newSnap),
            reason: trimmedReason,
          },
        });
      }

      return {
        notFound: false as const,
        invalidDates: false as const,
        subscriptionFieldsChanged,
        subscription: newSnap,
        auditLog: auditLog
          ? {
              ...auditLog,
              createdAt: toIsoOrNull(auditLog.createdAt),
            }
          : null,
      };
    });

    if (outcome.notFound) {
      return NextResponse.json({ error: "Company not found." }, { status: 404 });
    }
    if (outcome.invalidDates) {
      return NextResponse.json(
        { error: "Subscription end date cannot be earlier than the start date." },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        isSuspended,
        disabledModules,
        subscriptionPlan: outcome.subscription.subscriptionPlan,
        subscriptionBillingPeriod: outcome.subscription.subscriptionBillingPeriod,
        subscriptionStartDate: outcome.subscription.subscriptionStartDate,
        subscriptionEndDate: outcome.subscription.subscriptionEndDate,
        subscriptionSource: outcome.subscription.subscriptionSource,
        auditLog: outcome.auditLog,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error) {
    return handleApiError(error);
  }
}
