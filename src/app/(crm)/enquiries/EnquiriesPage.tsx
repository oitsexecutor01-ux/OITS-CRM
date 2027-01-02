"use client";

import { AddPageRecordsToCampaign } from "@/components/CampaignRecordActions";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import { RecordLocations } from "@/components/RecordLocations";
import type { LocationCompany } from "@/lib/location";
import { RecordDataStatus } from "@/components/RecordDataStatus";
import { PageHelp } from "@/components/PageHelp";
import { PlanLimitBanner, usePlanLimit } from "@/components/PlanLimitBanner";
import { ServicePicker } from "@/components/ServicePicker";
import { CategoryPipelineTabs, UNCATEGORIZED_PIPELINE, useServiceCategories } from "@/components/CategoryPipelineTabs";
import { matchCategoryIds } from "@/lib/service-catalog";
import { DashboardCalendar } from "@/components/DashboardCalendar";
import { PipelineRemoveButton } from "@/components/PipelineRemoveButton";
import { WorkflowActions } from "@/components/WorkflowActions";

import type { EnquiryStage } from "@prisma/client";
import { useRouter } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Plus,
  Search,
  LayoutList,
  Kanban,
  Calendar,
  Building2,
  User,
  BriefcaseBusiness,
  GripVertical,
} from "lucide-react";
import { CompanyContactSelect } from "@/components/CompanyContactSelect";
import { FormScanner } from "@/components/FormScanner";
import { ENQUIRY_SCAN_FIELDS, matchScannedCompany } from "@/lib/form-scan";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { canEditWork, canManageAllWork } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";
import { celebrate } from "@/lib/celebrate";
import { ENQUIRY_STAGES, formatCurrency, formatDate } from "@/lib/utils";

interface EnquiryRow {
  id: string;
  title: string;
  service: string;
  requirement: string;
  quotedAmount?: string | number | null;
  currency: string;
  stage: EnquiryStage;
  expectedDecisionDate?: string | null;
  notes?: string | null;
  lostReason?: string | null;
  companyId: string;
  contactId?: string | null;
  ownerId?: string | null;
  company: LocationCompany & {
    id: string;
    name: string;
    city?: string | null;
    client?: { id: string; clientCode: string } | null;
  };
  contact?: { id: string; name: string } | null;
  owner?: { id: string; name: string } | null;
  client?: { id: string; clientCode: string } | null;
  _count: { activities: number };
}

export default function EnquiriesPage() {
  return (
    <Suspense fallback={<div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />}>
      <EnquiriesPageContent />
    </Suspense>
  );
}

function EnquiriesPageContent() {
  const searchParams = useSearchParams();
  const initialStage = searchParams.get("stage") || "";
  const { user } = useAuth();
  const router = useRouter();
  const limit = usePlanLimit("Enquiry");
  const [actionError, setActionError] = useState("");
  const clientConversionPending = useRef(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const canWrite = user ? hasUserPermission(user, "enquiries:write") : false;

  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const catalogCategories = useServiceCategories();
  const [enquiries, setEnquiries] = useState<EnquiryRow[]>([]);
  const [companies, setCompanies] = useState<{ id: string; name: string }[]>([]);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState(initialStage);
  const [ownerFilter, setOwnerFilter] = useState("");
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const stageUpdatePending = useRef(false);
  const [updatingStage, setUpdatingStage] = useState(false);

  // Create Enquiry modal
  const [modalOpen, setModalOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [service, setService] = useState("");
  const [requirement, setRequirement] = useState("");
  const [quotedAmount, setQuotedAmount] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [stage, setStage] = useState<EnquiryRow["stage"]>("NEW");
  const [expectedDecisionDate, setExpectedDecisionDate] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [contactId, setContactId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const searchSequence = useRef(0);
  const interactionPending = useRef(false);
  useEffect(() => { interactionPending.current = modalOpen || updatingStage || !!draggedId || !!convertingId; }, [modalOpen, updatingStage, draggedId, convertingId]);
  const loadEnquiries = useCallback(async (background = false, signal?: AbortSignal, deferWhileInteracting = false) => {
    if (deferWhileInteracting && interactionPending.current) return;
    const sequence = ++searchSequence.current;
    if (!background) setLoading(true);
    try {
      const params = new URLSearchParams({ unconverted: "true" });
      if (search.trim()) params.set("search", search.trim());
      if (stageFilter) params.set("stage", stageFilter);
      if (ownerFilter) params.set("ownerId", ownerFilter);
      const res = await fetch(`/api/enquiries?${params.toString()}`, { signal, cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (signal?.aborted || sequence !== searchSequence.current) return;
      if (!res.ok) throw new Error(json.error || "Unable to load enquiries.");
      if (!background) setActionError("");
      if (deferWhileInteracting && interactionPending.current) return;
      const next: EnquiryRow[] = json.enquiries || [];
      setEnquiries(current => background && JSON.stringify(current) === JSON.stringify(next) ? current : next);
    } catch (error) {
      if (signal?.aborted || sequence !== searchSequence.current) return;
      // Keep the current board and any interaction intact on a background failure.
      if (background) return;
      setEnquiries([]);
      setActionError(error instanceof Error ? error.message : "Unable to load enquiries.");
    } finally {
      if (sequence === searchSequence.current) setLoading(false);
    }
  }, [search, stageFilter, ownerFilter]);
  useLiveRefresh(["enquiries", "leads", "clients", "companies", "contacts", "team"], signal => loadEnquiries(true, signal, true), !loading && !modalOpen && !updatingStage && !draggedId && !convertingId);


  useEffect(() => {
    let active = true;
    const sequence = searchSequence;
    void Promise.resolve().then(() => { if (active) return loadEnquiries(); });
    return () => { active = false; sequence.current++; };
  }, [loadEnquiries]);

  useEffect(() => {
    Promise.all([
      fetch("/api/companies").then((r) => (r.ok ? r.json() : { companies: [] })),
      fetch("/api/users").then((r) => (r.ok ? r.json() : { users: [] })),
    ])
      .then(([compData, userData]) => {
        setCompanies(compData.companies || []);
        setStaff(userData.users || []);
      })
      .catch(() => {});
  }, []);

  const openCreate = () => {
    setTitle("");
    setService("");
    setRequirement("");
    setQuotedAmount("");
    setCurrency("INR");
    setStage("NEW");
    setExpectedDecisionDate("");
    setCompanyId(companies[0]?.id || "");
    setContactId("");
    setOwnerId(user?.id || "");
    setNotes("");
    setFormError(null);
    setModalOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch("/api/enquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          service,
          requirement,
          quotedAmount: quotedAmount ? Number(quotedAmount) : null,
          currency,
          stage,
          expectedDecisionDate: expectedDecisionDate || null,
          companyId,
          contactId: contactId || null,
          ownerId: ownerId || null,
          notes: notes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Failed to create enquiry.");
        return;
      }
      setModalOpen(false);
      void loadEnquiries(true);
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleStageChange = async (enquiryId: string, newStage: EnquiryRow["stage"]) => {
    const enquiry = enquiries.find((e) => e.id === enquiryId);
    if (stageUpdatePending.current || convertingId || !enquiry || enquiry.stage === newStage || !canWrite || !canEditWork(user, enquiry.ownerId)) return;
    stageUpdatePending.current = true;
    setUpdatingStage(true);
    setActionError("");
    try {
      // Optimistic update
      setEnquiries((prev) =>
        prev.map((e) => (e.id === enquiryId ? { ...e, stage: newStage } : e))
      );
      const res = await fetch(`/api/enquiries/${enquiryId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: newStage }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update stage.");
      if (newStage === "WON") celebrate("won", { title: "Deal Won! 🏆", text: enquiry.company.name });
      await loadEnquiries(true);
    } catch (error) {
      // Restore the card even if the follow-up background read also fails.
      setEnquiries(current => current.map(row => row.id === enquiryId ? { ...row, stage: enquiry.stage } : row));
      setActionError(error instanceof Error ? error.message : "Unable to update stage.");
      await loadEnquiries(true);
    } finally {
      stageUpdatePending.current = false;
      setUpdatingStage(false);
    }
  };

  const goToClient = async (id: string) => {
    if (stageUpdatePending.current || clientConversionPending.current) return;
    clientConversionPending.current = true;
    setConvertingId(id); setActionError("");
    try {
      const res = await fetch(`/api/enquiries/${id}/convert-client`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({}) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to move enquiry to Clients.");
      if (!enquiries.find(enquiry => enquiry.id === id)?.company.client) celebrate("new-client");
      setEnquiries(current => current.filter(enquiry => enquiry.id !== id));
      router.push(`/clients/${json.client.id}`);
    } catch (error) { setActionError(error instanceof Error ? error.message : "Unable to move enquiry to Clients."); }
    finally { clientConversionPending.current = false; setConvertingId(null); }
  };

  const enquiryCategoryCounts: Record<string, number> = {};
  let enquiryUncategorizedCount = 0;
  const enquiryCategoryMap = new Map<string, string[]>();
  for (const enq of enquiries) {
    const matched = matchCategoryIds(enq.service, catalogCategories);
    enquiryCategoryMap.set(enq.id, matched);
    if (matched.length === 0) enquiryUncategorizedCount++;
    else for (const cid of matched) enquiryCategoryCounts[cid] = (enquiryCategoryCounts[cid] ?? 0) + 1;
  }
  const effectiveEnquiryCategory =
    categoryFilter !== "all" && categoryFilter !== UNCATEGORIZED_PIPELINE && !catalogCategories.some(c => c.id === categoryFilter)
      ? "all"
      : categoryFilter;
  const filterEnquiryByCategory = (enq: EnquiryRow, target: string) => {
    if (target === "all") return true;
    const matched = enquiryCategoryMap.get(enq.id) ?? [];
    return target === UNCATEGORIZED_PIPELINE ? matched.length === 0 : matched.includes(target);
  };
  const visibleEnquiries = enquiries.filter(enq => filterEnquiryByCategory(enq, effectiveEnquiryCategory));
  const enquirySections = catalogCategories.length > 0 && effectiveEnquiryCategory === "all"
    ? [
        ...catalogCategories.map(cat => ({ id: cat.id, name: cat.name, items: enquiries.filter(e => filterEnquiryByCategory(e, cat.id)) })),
        ...(enquiryUncategorizedCount > 0 ? [{ id: UNCATEGORIZED_PIPELINE, name: "Uncategorized", items: enquiries.filter(e => filterEnquiryByCategory(e, UNCATEGORIZED_PIPELINE)) }] : []),
      ]
    : null;

  return (
    <div className="space-y-6">
      {actionError && <p role="alert" className="text-sm text-rose-600">{actionError}</p>}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Enquiry Pipeline<PageHelp page="enquiries" /></h1>
          <p className="text-sm text-slate-500">
            New → Proposal Send → Qualified → Quotation → Negotiation → Won → Repeat.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <AddPageRecordsToCampaign type="enquiry" />
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setViewMode("kanban")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === "kanban"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                viewMode === "list"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <LayoutList className="h-3.5 w-3.5" />
              List
            </button>
          </div>

          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              disabled={companies.length === 0 || limit.atLimit}
              title={limit.limitTitle}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 transition"
            >
              <Plus className="h-4 w-4" />
              New Enquiry
            </button>
          )}
        </div>
      </div>

      <PlanLimitBanner {...limit} resource="Enquiry" />

      {/* Filters */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search enquiries"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search title, service, company..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Stages</option>
          {ENQUIRY_STAGES.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
        <select
          value={ownerFilter}
          onChange={(e) => setOwnerFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Owners</option>
          {staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      <RecordLocations title="Enquiry" loading={loading} records={enquiries.map(enquiry => ({ id: enquiry.id, name: `${enquiry.company.name} · ${enquiry.title}`, location: enquiry.company, href: `/enquiries/${enquiry.id}` }))} />

      {loading ? (
        <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      ) : (
        <div className="space-y-4">
          <CategoryPipelineTabs
            categories={catalogCategories}
            activeId={effectiveEnquiryCategory}
            onChange={setCategoryFilter}
            counts={enquiryCategoryCounts}
            totalCount={enquiries.length}
            uncategorizedCount={enquiryUncategorizedCount}
          />
          {viewMode === "kanban" ? (
            <div className="space-y-6">
              {(enquirySections ?? [{ id: effectiveEnquiryCategory, name: "", items: visibleEnquiries }]).map((sec) => (
                <div key={sec.id} className="space-y-2.5">
                  {sec.name && (
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold text-slate-800">{sec.name}</h2>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">{sec.items.length}</span>
                    </div>
                  )}
                  <div className="flex gap-4 overflow-x-auto pb-4">
                    {[...ENQUIRY_STAGES, ...(sec.items.some((e) => e.stage === "LOST") ? [{ key: "LOST" as const, label: "Lost (History)", color: "bg-rose-50 text-rose-700 border-rose-200" }] : [])].filter((s) => !stageFilter || s.key === stageFilter).map((col) => {
                      const items = sec.items.filter((e) => e.stage === col.key);
                      const total = items.reduce((sum, e) => sum + (e.quotedAmount ? Number(e.quotedAmount) : 0), 0);
                      return (
                        <div
                          key={`${sec.id}-${col.key}`}
                          onDragOver={(e) => { if (draggedId && canWrite && !updatingStage) e.preventDefault(); }}
                          onDrop={(event) => {
                            event.preventDefault();
                            if (draggedId && canWrite && !updatingStage) {
                              handleStageChange(draggedId, col.key);
                              setDraggedId(null);
                            }
                          }}
                          className="flex w-72 shrink-0 flex-col rounded-2xl border border-slate-200 bg-slate-100/70 p-3"
                        >
                          <div className="mb-3 flex items-center justify-between px-1">
                            <div className="flex items-center gap-2">
                              <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${col.color}`}>{col.label}</span>
                              <span className="text-xs font-semibold text-slate-500">{items.length}</span>
                            </div>
                            <span className="text-xs font-semibold text-slate-700">{formatCurrency(total)}</span>
                          </div>
                          <div className="space-y-2.5">
                            {items.length === 0 ? (
                              <div className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-400">Drop enquiry here</div>
                            ) : (
                              items.map((enq) => (
                                <div
                                  key={enq.id}
                                  draggable={!updatingStage && canWrite && canEditWork(user, enq.ownerId)}
                                  onDragStart={(event) => {
                                    event.dataTransfer.setData("text/plain", enq.id);
                                    event.dataTransfer.effectAllowed = "move";
                                    setDraggedId(enq.id);
                                  }}
                                  onDragEnd={() => setDraggedId(null)}
                                  className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-2xs hover:border-indigo-300 transition"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <Link href={`/enquiries/${enq.id}`} className="text-sm font-semibold text-slate-900 hover:text-indigo-600">{enq.title}</Link>
                                    {canWrite && canEditWork(user, enq.ownerId) && <GripVertical className="h-4 w-4 shrink-0 text-slate-300 cursor-grab" />}
                                  </div>
                                  <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500">
                                    <Building2 className="h-3.5 w-3.5 shrink-0" />
                                    <span className="truncate">{enq.company.name}</span><RecordDataStatus step="ENQUIRY" recordId={enq.id} />
                                  </div>
                                  <div className="mt-2 flex items-center justify-between text-xs">
                                    <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">{enq.service}</span>
                                    <span className="font-bold text-slate-900">{formatCurrency(enq.quotedAmount, enq.currency)}</span>
                                  </div>
                                  <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                                    <span className="inline-flex items-center gap-1"><User className="h-3 w-3" />{enq.owner?.name || "Unassigned"}</span>
                                    {enq.expectedDecisionDate && <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" />{formatDate(enq.expectedDecisionDate)}</span>}
                                  </div>
                                  <div className="mt-2 flex flex-wrap items-center gap-2">
                                    {!enq.client && enq.stage !== "REPEAT" && <WorkflowActions step="ENQUIRY" recordId={enq.id} />}
                                    <PipelineRemoveButton resource="enquiries" id={enq.id} name={enq.title} onRemoved={() => setEnquiries(rows => rows.filter(row => row.id !== enq.id))} />
                                  </div>
                                  {enq.stage === "REPEAT" && <Link href="/leads" className="mt-2 block text-xs font-semibold text-indigo-600">Repeat sent to Leads →</Link>}
                                  {enq.stage === "WON" && (
                                    <div className="mt-2">
                                      {enq.client ? (
                                        <Link href={`/clients/${enq.client.id}`} className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-emerald-50 py-1 text-[11px] font-semibold text-emerald-700">
                                          <BriefcaseBusiness className="h-3 w-3" />Client {enq.client.clientCode}
                                        </Link>
                                      ) : (
                                        canEditWork(user, enq.ownerId) && user && hasUserPermission(user, "enquiries:convert_client") && <button type="button" disabled={convertingId !== null} onClick={() => { void goToClient(enq.id); }} className="w-full rounded-lg bg-emerald-600 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50">{convertingId === enq.id ? "Moving…" : "Go to Client →"}</button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Enquiry</th>
                  <th className="px-5 py-3.5">Company</th>
                  <th className="px-5 py-3.5">Quoted</th>
                  <th className="px-5 py-3.5">Stage</th>
                  <th className="px-5 py-3.5">Decision Date</th>
                  <th className="px-5 py-3.5">Owner</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleEnquiries.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-slate-500">
                      No enquiries found.
                    </td>
                  </tr>
                ) : (
                  visibleEnquiries.map((enq) => (
                    <tr key={enq.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <Link
                          href={`/enquiries/${enq.id}`}
                          className="font-semibold text-slate-900 hover:text-indigo-600"
                        >
                          {enq.title}
                        </Link>
                        <div className="text-xs text-slate-500">{enq.service}</div>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {!enq.client && enq.stage !== "REPEAT" && <WorkflowActions step="ENQUIRY" recordId={enq.id} />}
                          <PipelineRemoveButton resource="enquiries" id={enq.id} name={enq.title} onRemoved={() => setEnquiries(rows => rows.filter(row => row.id !== enq.id))} />
                        </div>
                        {enq.stage === "REPEAT" && <Link href="/leads" className="mt-2 block text-xs font-semibold text-indigo-600">Repeat sent to Leads →</Link>}
                        {enq.stage === "WON" && (enq.client ? (
                          <Link href={`/clients/${enq.client.id}`} className="mt-2 block text-xs font-semibold text-emerald-700">Client {enq.client.clientCode} →</Link>
                        ) : canEditWork(user, enq.ownerId) && user && hasUserPermission(user, "enquiries:convert_client") && (
                          <button type="button" disabled={convertingId !== null || updatingStage} onClick={() => { void goToClient(enq.id); }} className="mt-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">{convertingId === enq.id ? "Moving…" : "Go to Client →"}</button>
                        ))}
                      </td>
                      <td className="px-5 py-3.5">
                        <Link
                          href={`/companies/${enq.company.id}`}
                          className="text-sm font-medium text-indigo-600 hover:underline"
                        >
                          {enq.company.name}
                          <RecordDataStatus step="ENQUIRY" recordId={enq.id} />
                        </Link>
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-slate-900">
                        {formatCurrency(enq.quotedAmount, enq.currency)}
                      </td>
                      <td className="px-5 py-3.5">
                        <select
                          value={enq.stage}
                          disabled={updatingStage || !canWrite || !canEditWork(user, enq.ownerId)}
                          onChange={(e) =>
                            handleStageChange(enq.id, e.target.value as EnquiryRow["stage"])
                          }
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                        >
                          {enq.stage === "LOST" && <option value="LOST">Lost (History)</option>}
                          {ENQUIRY_STAGES.map((s) => (
                            <option key={s.key} value={s.key}>
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">
                        {formatDate(enq.expectedDecisionDate)}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-600">
                        {enq.owner?.name || "Unassigned"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}</div>
      )}

      <DashboardCalendar step="ENQUIRY" />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="New Enquiry"
        subtitle="Create a sales enquiry linked to an existing company."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <FormScanner fields={ENQUIRY_SCAN_FIELDS} companies={companies} values={{ companyName: companies.find(c => c.id === companyId)?.name, title, service, requirement, quotedAmount, expectedDecisionDate }} onApply={scan => {
            if (scan.companyName) {
              setContactId("");
              const match = matchScannedCompany(companies, scan.companyName);
              if (!match) { setCompanyId(""); setFormError("Scanned company has no unique match. Select an existing company below, or add it in Data first."); }
              else { setCompanyId(match.id); setFormError(null); }
            }
            if (scan.title) setTitle(scan.title);
            if (scan.service) setService(scan.service);
            if (scan.requirement) setRequirement(scan.requirement);
            if (scan.quotedAmount) setQuotedAmount(scan.quotedAmount);
            if (scan.expectedDecisionDate) setExpectedDecisionDate(scan.expectedDecisionDate);
          }} />
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Company *</label>
            <select
              value={companyId}
              onChange={(e) => { setCompanyId(e.target.value); setContactId(""); }}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              required
            >
              <option value="">Select company</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <CompanyContactSelect companyId={companyId} value={contactId} onChange={setContactId} />
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Enquiry Title *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Custom CRM Rollout"
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <div>
              <ServicePicker value={service} onChange={setService} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Requirement *
            </label>
            <textarea
              rows={3}
              value={requirement}
              onChange={(e) => setRequirement(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Quoted Amount
              </label>
              <input
                type="number"
                min={0}
                value={quotedAmount}
                onChange={(e) => setQuotedAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Stage</label>
              <select
                value={stage}
                onChange={(e) => setStage(e.target.value as EnquiryRow["stage"])}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                {ENQUIRY_STAGES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Decision Date
              </label>
              <input
                type="date"
                value={expectedDecisionDate}
                onChange={(e) => setExpectedDecisionDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Owner</label>
            <select
              value={ownerId}
                disabled={!canManageAllWork(user)}
              onChange={(e) => setOwnerId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="">Unassigned</option>
              {staff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Creating..." : "Create Enquiry"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
