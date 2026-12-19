"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Calculator,
  Check,
  GraduationCap,
  HeartPulse,
  Laptop,
  Megaphone,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  Search,
  Users,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";
import { LoginBirdsBackground } from "@/components/LoginBirdsBackground";
import {
  ADDITIONAL_FEATURES,
  type AdditionalFeatureId,
  BASIC_FEATURE_LABELS,
  BUSINESS_CATEGORY_PRESETS,
  type BusinessCategoryId,
  COMPANY_SIZES,
  type CompanySize,
  getBusinessCategoryPreset,
} from "@/lib/business-categories";

const CATEGORY_ICONS: Partial<Record<BusinessCategoryId, React.ComponentType<{ className?: string }>>> = {
  MARKETING: Megaphone,
  EDUCATION: GraduationCap,
  ACCOUNTS: Calculator,
  SPORTS: Trophy,
  REAL_ESTATE: Building2,
  IT_SAAS: Laptop,
  HEALTHCARE: HeartPulse,
  OTHER: Briefcase,
};

interface MeResponse {
  user?: {
    id: string;
    name: string;
    isOwner?: boolean;
    organization?: {
      id: string;
      name: string;
      businessCategory: string;
      companySize?: CompanySize | "";
      customBusinessCategory: string;
      enabledFeatures?: AdditionalFeatureId[];
      featuresConfigured?: boolean;
      onboardingCompleted: boolean;
      categoryChangeApproved?: boolean;
    } | null;
  };
}

export default function OnboardingPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [featuresOnly, setFeaturesOnly] = useState(false);
  const [approvalRequired, setApprovalRequired] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [alreadyCompleted, setAlreadyCompleted] = useState(false);
  const [selected, setSelected] = useState<BusinessCategoryId>("MARKETING");
  const [customCategory, setCustomCategory] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [companySize, setCompanySize] = useState<CompanySize | "">("");
  const [enabledFeatures, setEnabledFeatures] = useState<AdditionalFeatureId[]>([
    ...BUSINESS_CATEGORY_PRESETS[0].recommendedFeatures,
  ]);
  const [overwriteCatalog, setOverwriteCatalog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 401) {
          router.replace("/login");
          return null;
        }
        return (await res.json().catch(() => null)) as MeResponse | null;
      })
      .then((data) => {
        if (!active || !data?.user) return;
        const org = data.user.organization;
        if (org) {
          setCompanyName(org.name);
          if (COMPANY_SIZES.some((size) => size.id === org.companySize)) setCompanySize(org.companySize!);
          setAlreadyCompleted(org.onboardingCompleted);
          const isFeaturesMode = new URLSearchParams(window.location.search).get("mode") === "features";
          if (org.onboardingCompleted && isFeaturesMode) {
            setFeaturesOnly(true);
            setStep(2);
          } else if (org.onboardingCompleted && !org.categoryChangeApproved) {
            setApprovalRequired(true);
          }
          const preset = getBusinessCategoryPreset(org.businessCategory);
          if (preset) {
            setSelected(preset.id);
            if (org.featuresConfigured) {
              setEnabledFeatures(org.enabledFeatures ?? []);
            } else {
              setEnabledFeatures([...preset.recommendedFeatures]);
            }
          }
          if (org.customBusinessCategory) {
            setCustomCategory(org.customBusinessCategory);
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  const activePreset = getBusinessCategoryPreset(selected) ?? BUSINESS_CATEGORY_PRESETS[0];

  function handleSelectCategory(id: BusinessCategoryId) {
    if (id === selected) return;
    setSelected(id);
    setError("");
    const preset = getBusinessCategoryPreset(id);
    setEnabledFeatures(preset ? [...preset.recommendedFeatures] : []);
  }

  function handleNextStep() {
    if (selected === "OTHER" && customCategory.trim().length < 2) {
      setError("Please enter your business category (at least 2 characters).");
      return;
    }
    setError("");
    setStep(2);
  }

  function toggleFeature(id: AdditionalFeatureId) {
    setEnabledFeatures((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!companySize) {
      setError("Please select your company size.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/onboarding/category", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: selected,
          customCategory: selected === "OTHER" ? customCategory : "",
          enabledFeatures,
          companySize,
          overwriteCatalog: alreadyCompleted ? overwriteCatalog : true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Unable to save your business category.");
      }
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save your business category.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveFeaturesOnly() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/onboarding/features", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabledFeatures }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Unable to update workspace features.");
      }
      window.dispatchEvent(new Event("oits:workspace-updated"));
      router.replace("/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update workspace features.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative isolate flex min-h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-background via-secondary to-accent p-4 sm:p-6">
      <LoginBirdsBackground />
      <section className="relative z-10 w-full max-w-5xl rounded-2xl border border-border bg-card p-6 shadow-xl sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-5">
          <div className="space-y-1">
            <BrandLogo />
            <h1 className="pt-2 text-2xl font-bold tracking-tight">
              {alreadyCompleted ? "Update workspace setup" : `Set up ${companyName || "your CRM"}`}
            </h1>
            <p className="text-sm text-muted-foreground">
              {featuresOnly
                ? `Choose additional modules for ${selected === "OTHER" ? customCategory.trim() || "your business" : activePreset.label}.`
                : step === 1
                  ? "Step 1 of 3: Choose your business category to tailor your workspace."
                  : step === 2 ? `Step 2 of 3: Choose additional modules for ${selected === "OTHER" ? customCategory.trim() || "your business" : activePreset.label}.` : "Step 3 of 3: How many people work at your company?"}
            </p>
          </div>
          <div className="flex items-center gap-3">
            {!featuresOnly && (
              <div className="flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-3 py-1.5 text-xs font-semibold">
                <span className={step === 1 ? "text-primary" : "text-muted-foreground"}>1. Category</span>
                <span className="text-muted-foreground">/</span>
                <span className={step === 2 ? "text-primary" : "text-muted-foreground"}>2. Features</span>
                <span className="text-muted-foreground">/</span>
                <span className={step === 3 ? "text-primary" : "text-muted-foreground"}>3. Company Size</span>
              </div>
            )}
            {alreadyCompleted && (
              <button
                type="button"
                onClick={() => router.replace("/")}
                className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-accent"
              >
                Back to Dashboard
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="py-16 text-center text-sm text-muted-foreground">Loading your workspace…</div>
        ) : approvalRequired ? (
          <div className="mt-6 space-y-4 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
            <h2 className="text-base font-bold">OITS CRM Admin Approval Required</h2>
            <p>Your business category is locked after initial setup. To change your business category (Step 1 → 2 → 3), submit a request in Settings for OITS CRM Admin approval.</p>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={() => router.replace("/settings")} className="rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">
                Go to Settings
              </button>
              <button type="button" onClick={() => { setApprovalRequired(false); setFeaturesOnly(true); setStep(2); }} className="rounded-lg border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground">
                Change Modules (Step 2)
              </button>
            </div>
          </div>
        ) : step === 1 ? (
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                <input
                  aria-label="Search business categories"
                  className="w-full bg-transparent text-sm outline-none"
                  placeholder="Search business categories…"
                  value={categorySearch}
                  onChange={(e) => setCategorySearch(e.target.value)}
                />
              </label>
              <div className="grid max-h-[440px] gap-3 overflow-y-auto p-1 sm:grid-cols-2">
                {BUSINESS_CATEGORY_PRESETS.filter((preset) =>
                  `${preset.label} ${preset.tagline}`.toLowerCase().includes(categorySearch.trim().toLowerCase())
                ).map((preset) => {
                  const Icon = CATEGORY_ICONS[preset.id] ?? Briefcase;
                  const isSelected = selected === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectCategory(preset.id)}
                      aria-pressed={isSelected}
                      className={`flex items-start gap-3 rounded-xl border p-4 text-left transition ${
                        isSelected
                          ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                          : "border-border bg-background hover:border-primary/40 hover:bg-accent/40"
                      }`}
                    >
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                          isSelected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                        }`}
                      >
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-foreground">{preset.label}</span>
                          {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">{preset.tagline}</p>
                      </div>
                    </button>
                  );
                })}
                {!BUSINESS_CATEGORY_PRESETS.some((preset) => `${preset.label} ${preset.tagline}`.toLowerCase().includes(categorySearch.trim().toLowerCase())) && (
                  <p className="py-6 text-center text-sm text-muted-foreground sm:col-span-2">No matching categories. Try another search.</p>
                )}
              </div>

              {selected === "OTHER" && (
                <label className="grid gap-1.5 text-sm font-medium">
                  Your business category
                  <input
                    required
                    minLength={2}
                    maxLength={100}
                    placeholder="e.g., Logistics, Hospitality, Manufacturing"
                    className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
                    value={customCategory}
                    onChange={(e) => {
                      setCustomCategory(e.target.value);
                      setError("");
                    }}
                  />
                </label>
              )}
            </div>

            <aside className="flex flex-col justify-between rounded-xl border border-border bg-muted/30 p-5 lg:col-span-5">
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
                  <Sparkles className="h-4 w-4" />
                  Tailored CRM Preview
                </div>

                <div>
                  <h2 className="text-lg font-bold text-foreground">{activePreset.workspaceTitle}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">{activePreset.pipelineFocus}</p>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Recommended Flow
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {activePreset.workflowSteps.map((stepLabel, idx) => (
                      <span
                        key={stepLabel}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-xs font-medium"
                      >
                        <span className="text-primary">{idx + 1}.</span> {stepLabel}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Pre-loaded Services
                  </p>
                  <div className="mt-2 space-y-2">
                    {activePreset.serviceGroups.map((group) => (
                      <div key={group.name} className="rounded-lg border border-border bg-background p-2.5">
                        <p className="text-xs font-semibold text-foreground">{group.name}</p>
                        <p className="mt-1 text-xs text-muted-foreground">{group.services.join(" • ")}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-6 space-y-3">
                {error && (
                  <p role="alert" className="text-sm font-medium text-red-600">
                    {error}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleNextStep}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-95"
                >
                  Next: Choose Features
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </aside>
          </div>
        ) : step === 2 ? (
          <div className="mt-6 grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-semibold text-foreground">
                    Additional Features ({enabledFeatures.length} selected)
                  </h2>
                </div>
                <span className="text-xs text-muted-foreground">
                  {selected === "OTHER"
                    ? "Select the additional modules you need"
                    : `Recommended for ${activePreset.shortLabel} pre-selected`}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {ADDITIONAL_FEATURES.map((feature) => {
                  const checked = enabledFeatures.includes(feature.id);
                  const isRecommended = activePreset.recommendedFeatures.includes(feature.id);
                  return (
                    <label
                      key={feature.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                        checked
                          ? "border-primary/60 bg-primary/5 ring-1 ring-primary/20"
                          : "border-border bg-background hover:border-primary/30"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFeature(feature.id)}
                        className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-foreground">{feature.label}</span>
                          {isRecommended && (
                            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                              Recommended
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{feature.description}</p>
                      </div>
                    </label>
                  );
                })}
              </div>

              {alreadyCompleted && (
                <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={overwriteCatalog}
                    onChange={(e) => setOverwriteCatalog(e.target.checked)}
                    className="h-4 w-4 rounded border-border"
                  />
                  <span>Replace current Categories &amp; Services with {activePreset.shortLabel} defaults</span>
                </label>
              )}
            </div>

            <aside className="flex flex-col justify-between rounded-xl border border-border bg-muted/30 p-5 lg:col-span-4">
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-primary">Selected Category</p>
                  <p className="mt-1 text-base font-bold text-foreground">
                    {selected === "OTHER" ? customCategory.trim() || "Other Business" : activePreset.label}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Basic Features (Always Included)
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {BASIC_FEATURE_LABELS.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-foreground"
                      >
                        <Check className="h-3 w-3 text-emerald-600" />
                        {item}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="mt-6 space-y-3">
                {error && (
                  <p role="alert" className="text-sm font-medium text-red-600">
                    {error}
                  </p>
                )}
                <div className="flex gap-2">
                  {featuresOnly ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveFeaturesOnly()}
                      className="flex-1 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-50"
                    >
                      {busy ? "Saving…" : "Save & Back to Dashboard"}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setError("");
                          setStep(1);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-4 py-3 text-sm font-semibold hover:bg-accent"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={() => { setError(""); setStep(3); }}
                        className="flex-1 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-95"
                      >
                        Next: Company Size
                      </button>
                    </>
                  )}
                </div>
              </div>
            </aside>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 grid gap-6 lg:grid-cols-12">
            <fieldset className="space-y-3 lg:col-span-7">
              <legend className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <Users className="h-4 w-4 text-primary" /> Company Size
              </legend>
              {COMPANY_SIZES.map((size) => (
                <label key={size.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-4 transition ${companySize === size.id ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "border-border bg-background hover:border-primary/40"}`}>
                  <input type="radio" name="companySize" required value={size.id} checked={companySize === size.id}
                    onChange={() => { setCompanySize(size.id); setError(""); }}
                    className="h-4 w-4 accent-primary" />
                  <span className="text-sm font-semibold">{size.label}</span>
                </label>
              ))}
            </fieldset>
            <aside className="flex flex-col justify-between rounded-xl border border-border bg-muted/30 p-5 lg:col-span-5">
              <div className="space-y-4">
                <h2 className="text-base font-bold">Workspace Summary</h2>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Business Category</p>
                  <p className="mt-1 text-sm font-medium">{selected === "OTHER" ? customCategory : activePreset.label}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Additional Features</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {ADDITIONAL_FEATURES.filter((feature) => enabledFeatures.includes(feature.id)).map((feature) => (
                      <span key={feature.id} className="rounded-md border border-border bg-background px-2 py-1 text-xs">{feature.label}</span>
                    ))}
                    {!enabledFeatures.length && <span className="text-sm text-muted-foreground">Basic features only</span>}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Company Size</p>
                  <p className="mt-1 text-sm font-medium">{COMPANY_SIZES.find((size) => size.id === companySize)?.label ?? "Not selected"}</p>
                </div>
                <p className="text-xs text-muted-foreground">Company size is for workspace information only. It does not change your subscription or staff permissions.</p>
              </div>
              <div className="mt-6 space-y-3">
                {error && <p role="alert" className="text-sm font-medium text-red-600">{error}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => { setError(""); setStep(2); }} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-4 py-3 text-sm font-semibold hover:bg-accent disabled:opacity-50">
                    <ArrowLeft className="h-4 w-4" /> Back
                  </button>
                  <button type="submit" disabled={busy || !companySize} className="flex-1 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition hover:opacity-95 disabled:opacity-50">
                    {busy ? "Setting up…" : "Finish & Open CRM"}
                  </button>
                </div>
              </div>
            </aside>
          </form>
        )}
      </section>
    </main>
  );
}
