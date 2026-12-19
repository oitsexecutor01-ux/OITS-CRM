import assert from "node:assert/strict";
import test from "node:test";
import {
  BUSINESS_CATEGORY_IDS,
  BUSINESS_CATEGORY_PRESETS,
  COMPANY_SIZES,
  buildServiceCatalogForCategory,
  displayBusinessCategory,
  isRouteEnabledForOrg,
  onboardingCategorySchema,
} from "../src/lib/business-categories";
import { catalogCategoriesSchema } from "../src/lib/service-catalog";

test("onboardingCategorySchema validates preset categories, enabledFeatures, and OTHER custom input", () => {
  assert.equal(onboardingCategorySchema.parse({ category: "MARKETING" }).category, "MARKETING");
  assert.equal(onboardingCategorySchema.parse({ category: "EDUCATION" }).category, "EDUCATION");
  assert.equal(onboardingCategorySchema.parse({ category: "ACCOUNTS" }).category, "ACCOUNTS");
  assert.equal(onboardingCategorySchema.parse({ category: "SPORTS" }).category, "SPORTS");

  const withFeatures = onboardingCategorySchema.parse({
    category: "MARKETING",
    enabledFeatures: ["FINANCE", "WHATSAPP"],
  });
  assert.deepEqual(withFeatures.enabledFeatures, ["FINANCE", "WHATSAPP"]);

  assert.equal(onboardingCategorySchema.safeParse({ category: "UNKNOWN" }).success, false);
  assert.equal(onboardingCategorySchema.safeParse({ category: "MARKETING", enabledFeatures: ["INVALID"] }).success, false);
  assert.equal(onboardingCategorySchema.safeParse({ category: "OTHER", customCategory: "" }).success, false);
  assert.equal(
    onboardingCategorySchema.parse({ category: "OTHER", customCategory: "Logistics" }).customCategory,
    "Logistics",
  );
});

test("isRouteEnabledForOrg keeps basic routes and filters optional routes when configured", () => {
  assert.equal(isRouteEnabledForOrg("/finance", { featuresConfigured: false, enabledFeatures: [] }), true);
  assert.equal(isRouteEnabledForOrg("/leads", { featuresConfigured: true, enabledFeatures: [] }), true);
  assert.equal(isRouteEnabledForOrg("/finance", { featuresConfigured: true, enabledFeatures: [] }), false);
  assert.equal(isRouteEnabledForOrg("/finance", { featuresConfigured: true, enabledFeatures: ["FINANCE"] }), true);
  assert.equal(isRouteEnabledForOrg("/production", { featuresConfigured: true, enabledFeatures: ["FINANCE"] }), false);
});

test("every business category builds a valid ServiceCatalog preset", () => {
  for (const id of BUSINESS_CATEGORY_IDS) {
    const categories = buildServiceCatalogForCategory(id);
    assert.ok(categories.length >= 1, `Expected at least 1 service group for ${id}`);
    const parsed = catalogCategoriesSchema.parse(categories);
    assert.equal(parsed.length, categories.length);
  }
});

test("displayBusinessCategory formats presets and custom categories", () => {
  assert.equal(displayBusinessCategory("MARKETING"), "Marketing & Advertising");
  assert.equal(displayBusinessCategory("SPORTS"), "Sports & Fitness");
  assert.equal(displayBusinessCategory("OTHER", "Logistics"), "Logistics");
  assert.equal(displayBusinessCategory("OTHER", ""), "Other Business");
  assert.equal(displayBusinessCategory(""), "");
});


test("all 30 requested industries and both legacy categories have individual presets", () => {
  assert.equal(BUSINESS_CATEGORY_IDS.length, 32);
  assert.equal(BUSINESS_CATEGORY_PRESETS.length, 32);
  assert.equal(new Set(BUSINESS_CATEGORY_PRESETS.map(preset => preset.id)).size, 32);
  for (const id of BUSINESS_CATEGORY_IDS) {
    assert.ok(BUSINESS_CATEGORY_PRESETS.some(preset => preset.id === id));
    assert.equal(onboardingCategorySchema.parse({ category: id, ...(id === "OTHER" ? { customCategory: "Custom Industry" } : {}) }).category, id);
  }
});

test("company size accepts only supported values while preserving compatibility for older clients", () => {
  for (const { id } of COMPANY_SIZES) {
    assert.equal(onboardingCategorySchema.parse({ category: "MARKETING", companySize: id }).companySize, id);
  }
  assert.equal(onboardingCategorySchema.safeParse({ category: "MARKETING", companySize: "invalid" }).success, false);
  assert.equal(onboardingCategorySchema.parse({ category: "MARKETING" }).companySize, undefined);
});
