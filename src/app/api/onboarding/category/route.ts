import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { systemPrisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { isLeadership } from "@/lib/organization";
import {
  buildServiceCatalogForCategory,
  getBusinessCategoryPreset,
  onboardingCategorySchema,
} from "@/lib/business-categories";

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;

  if (!user.isOwner && !isLeadership(user)) {
    return NextResponse.json(
      { error: "Only the company owner or leadership can set up the business category." },
      { status: 403 },
    );
  }

  try {
    const input = onboardingCategorySchema.parse(await request.json());
    const customBusinessCategory = input.category === "OTHER" ? input.customCategory.trim() : "";
    const preset = getBusinessCategoryPreset(input.category);
    const enabledFeatures = [...new Set(input.enabledFeatures ?? preset?.recommendedFeatures ?? [])];
    const presetCategories = buildServiceCatalogForCategory(input.category);

    const catalogId = user.organizationId === "legacy-sivan-films" ? "main" : `catalog:${user.organizationId}`;

    const result = await systemPrisma.$transaction(async (tx) => {
      const existingOrg = await tx.organization.findUniqueOrThrow({
        where: { id: user.organizationId },
        select: { onboardingCompleted: true, categoryChangeApproved: true },
      });
      if (existingOrg.onboardingCompleted && !existingOrg.categoryChangeApproved) {
        return "FORBIDDEN" as const;
      }

      const organization = await tx.organization.update({
        where: { id: user.organizationId },
        data: {
          businessCategory: input.category,
          ...(input.companySize ? { companySize: input.companySize } : {}),
          customBusinessCategory,
          enabledFeatures,
          featuresConfigured: true,
          onboardingCompleted: true,
          categoryChangeApproved: false,
        },
        select: {
          id: true,
          name: true,
          businessCategory: true,
          companySize: true,
          customBusinessCategory: true,
          enabledFeatures: true,
          featuresConfigured: true,
          onboardingCompleted: true,
        },
      });

      await tx.categoryChangeRequest.updateMany({
        where: { organizationId: user.organizationId, status: "APPROVED" },
        data: { status: "COMPLETED" },
      });

      const existingCatalog = await tx.serviceCatalog.findUnique({ where: { id: catalogId } });
      let categoriesSeeded = false;

      if (!existingCatalog) {
        await tx.serviceCatalog.create({
          data: {
            id: catalogId,
            organizationId: user.organizationId,
            categories: presetCategories as unknown as Prisma.InputJsonValue,
          },
        });
        categoriesSeeded = true;
      } else {
        const isEmpty = !Array.isArray(existingCatalog.categories) || existingCatalog.categories.length === 0;
        if (isEmpty || input.overwriteCatalog) {
          await tx.serviceCatalog.update({
            where: { id: catalogId },
            data: {
              categories: presetCategories as unknown as Prisma.InputJsonValue,
              version: { increment: 1 },
            },
          });
          categoriesSeeded = true;
        }
      }

      return { organization, categoriesSeeded };
    });

    if (result === "FORBIDDEN") {
      return NextResponse.json(
        { error: "Business category change requires OITS CRM Admin approval. Request a change in Settings." },
        { status: 403 },
      );
    }

    return NextResponse.json({
      ok: true,
      organization: result.organization,
      categoriesSeeded: result.categoriesSeeded,
    });
  } catch (error) {
    return handleApiError(error);
  }
}
