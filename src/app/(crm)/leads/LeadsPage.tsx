"use client";

import { AddPageRecordsToCampaign } from "@/components/CampaignRecordActions";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import { RecordLocations } from "@/components/RecordLocations";
import { LocationFields, emptyLocation, locationDraft } from "@/components/ClientLocation";
import { hasCoordinates, locationSchema, type LocationCompany } from "@/lib/location";
import { RecordDataStatus } from "@/components/RecordDataStatus";
import { PageHelp } from "@/components/PageHelp";
import { PlanLimitBanner, usePlanLimit } from "@/components/PlanLimitBanner";
import { ServicePicker } from "@/components/ServicePicker";
import { CategoryPipelineTabs, UNCATEGORIZED_PIPELINE, useServiceCategories } from "@/components/CategoryPipelineTabs";
import { matchCategoryIds } from "@/lib/service-catalog";
import { DashboardCalendar } from "@/components/DashboardCalendar";
import { PipelineRemoveButton } from "@/components/PipelineRemoveButton";
import { WorkflowActions } from "@/components/WorkflowActions";

import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Search,
  Sparkles,
  ArrowRightCircle,
  MessageSquarePlus,
  Pencil,
  Phone,
  Mail,
  GripVertical,
} from "lucide-react";
import { CompanyContactSelect } from "@/components/CompanyContactSelect";
import { FormScanner } from "@/components/FormScanner";
import { LEAD_SCAN_FIELDS, ENQUIRY_SCAN_FIELDS } from "@/lib/form-scan";
import { Modal } from "@/components/Modal";
import { ActivityTimeline, type ActivityItem } from "@/components/ActivityTimeline";
import { useAuth } from "@/components/AppShell";
import { canEditWork, canManageAllWork } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";
import { savedExtraPhones } from "@/lib/profile-contact";
import { LEAD_PIPELINE, leadPipelineStage, savedProfileLocation, savedSalesProfile } from "@/lib/sales-flow-client";
import { LEAD_SOURCES, formatDateTime } from "@/lib/utils";
import { celebrate } from "@/lib/celebrate";

interface LeadRow {
  id: string;
  companyId?: string | null;
  company?: LocationCompany | null;
  companyName: string;
  contactName: string;
  jobTitle?: string | null;
  email?: string | null;
  phone?: string | null;
  whatsappNumber?: string | null;
  city?: string | null;
  industry?: string | null;
  source: string;
  status: "NEW" | "PROPOSAL_SENT" | "QUALIFIED" | "QUOTATION" | "CONTACTED" | "UNQUALIFIED" | "CONVERTED";
  profile?: unknown;
  notes?: string | null;
  lastOutreachAt?: string | null;
  assignedStaffId?: string | null;
  assignedStaff?: { id: string; name: string } | null;
  convertedEnquiry?: { id: string; title: string; stage: string } | null;
  _count: { activities: number };
}

const STATUS_BADGE: Record<LeadRow["status"], string> = {
  NEW: "bg-slate-100 text-slate-700",
  PROPOSAL_SENT: "bg-blue-50 text-blue-700",
  QUOTATION: "bg-purple-50 text-purple-700",
  CONTACTED: "bg-sky-50 text-sky-700",
  QUALIFIED: "bg-indigo-50 text-indigo-700",
  UNQUALIFIED: "bg-rose-50 text-rose-700",
  CONVERTED: "bg-emerald-50 text-emerald-700",
};

export default function LeadsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const canWrite = user ? hasUserPermission(user, "leads:write") : false;
  const canConvert = user ? hasUserPermission(user, "leads:convert") : false;
  const canAssign = user ? hasUserPermission(user, "assignments:manage") : false;
  const canWriteActivity = user ? hasUserPermission(user, "activities:write") : false;

  const [viewMode, setViewMode] = useState<"pipeline" | "list">("pipeline");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const catalogCategories = useServiceCategories();
  const [movingId, setMovingId] = useState<string | null>(null);
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<LeadRow["status"] | null>(null);
  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [staff, setStaff] = useState<{ id: string; name: string; onLeave?: boolean }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");

  const limit = usePlanLimit("Lead");

  // Create/Edit Lead modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LeadRow | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsappNumber, setWhatsappNumber] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [industry, setIndustry] = useState("");
  const [source, setSource] = useState("Website");
  const [status, setStatus] = useState<LeadRow["status"]>("NEW");
  const [assignedStaffId, setAssignedStaffId] = useState("");
  const [notes, setNotes] = useState("");
  const [leadServices, setLeadServices] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [step, setStep] = useState(1);
  const [location, setLocation] = useState({ ...emptyLocation });
  // A company-linked lead uses the company's address. Older leads without an
  // address keep the single-step edit form.
  const hasLocationStep = !editing || (!editing.companyId && savedProfileLocation(editing.profile) !== null);

  // Outreach / Activity modal
  const [outreachLead, setOutreachLead] = useState<LeadRow | null>(null);
  const [leadActivities, setLeadActivities] = useState<ActivityItem[]>([]);

  // Convert to Enquiry modal
  const [convertLead, setConvertLead] = useState<LeadRow | null>(null);
  const [enqContactId, setEnqContactId] = useState("");
  const [enqTitle, setEnqTitle] = useState("");
  const [enqService, setEnqService] = useState("");
  const [enqReq, setEnqReq] = useState("");
  const [enqAmount, setEnqAmount] = useState("");
  const [enqDate, setEnqDate] = useState("");
  const conversionPending = useRef(false);
  const stagePending = useRef(false);
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);

  const loadLeads = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (statusFilter) params.set("status", statusFilter);
    if (sourceFilter) params.set("source", sourceFilter);
    const res = await fetch(`/api/leads?${params.toString()}`, { cache: "no-store" });
    if (!res.headers.get("content-type")?.includes("application/json")) {
      throw new Error("The server returned an unexpected response while loading leads.");
    }
    const json: { error?: string; leads?: LeadRow[] } = await res.json();
    if (!res.ok) {
      throw new Error(json.error || "Failed to load leads.");
    }
    if (!Array.isArray(json.leads)) {
      throw new Error("The server returned invalid lead data.");
    }
    return json.leads;
  }, [search, statusFilter, sourceFilter]);
  useLiveRefresh(["leads", "data", "enquiries", "companies", "contacts", "imports", "team"], async signal => {
    try {
      const rows = await loadLeads();
      if (!signal.aborted) { setLeads(rows); setLoadError(null); }
    } catch {
      // Keep current list on background refresh failure.
    }
  });


  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return null;
      setLoading(true);
      return loadLeads();
    })
      .then((loadedLeads) => {
        if (!active || !loadedLeads) return;
        setLeads(loadedLeads);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLeads([]);
        setLoadError(error instanceof Error ? error.message : "Unable to load leads.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadLeads]);

  useEffect(() => {
    fetch("/api/users")
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((d) => setStaff(d.users || []))
      .catch(() => {});
  }, []);

  const openCreate = () => {
    setEditing(null);
    setCompanyName("");
    setContactName("");
    setJobTitle("");
    setPhone("");
    setWhatsappNumber("");
    setEmail("");
    setCity("");
    setIndustry("");
    setSource("Website");
    setStatus("NEW");
    setAssignedStaffId(user?.id || "");
    setNotes("");
    setLeadServices("");
    setStep(1);
    setLocation({ ...emptyLocation });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (l: LeadRow) => {
    setEditing(l);
    setCompanyName(l.companyName);
    setContactName(l.contactName);
    setJobTitle(l.jobTitle || "");
    setPhone(l.phone || "");
    setWhatsappNumber(l.whatsappNumber || "");
    setEmail(l.email || "");
    setCity(l.city || "");
    setIndustry(l.industry || "");
    setSource(l.source);
    setStatus(leadPipelineStage(l.status) as LeadRow["status"]);
    setAssignedStaffId(l.assignedStaffId || "");
    setNotes(l.notes || "");
    setLeadServices(savedSalesProfile(l.profile)?.service || "");
    setStep(1);
    setLocation(locationDraft(savedProfileLocation(l.profile) ?? {}));
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (hasLocationStep && step === 1) { setStep(2); return; }
    let savedLocation;
    if (hasLocationStep) {
      const validated = locationSchema.safeParse({ ...location, latitude: location.latitude === "" ? undefined : Number(location.latitude), longitude: location.longitude === "" ? undefined : Number(location.longitude) });
      if (!validated.success) { setFormError(validated.error.issues[0].message); return; }
      savedLocation = validated.data;
    }
    setSubmitting(true);
    try {
      const url = editing ? `/api/leads/${editing.id}` : "/api/leads";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName,
          service: leadServices,
          contactName,
          jobTitle: jobTitle || null,
          phone: phone || null,
          whatsappNumber: whatsappNumber || null,
          email: email || null,
          city: savedLocation ? savedLocation.city : city || null,
          ...(savedLocation ? { location: savedLocation } : {}),
          industry: industry || null,
          source,
          status,
          assignedStaffId: assignedStaffId || null,
          notes: notes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFormError(json.error || "Failed to save lead.");
        return;
      }
      setModalOpen(false);
      if (!editing) {
        void limit.refreshUsage();
        // Clear filters so the new lead is visible; changing them reloads the list.
        setCategoryFilter("all");
        if (search || statusFilter || sourceFilter) {
          setSearch(""); setStatusFilter(""); setSourceFilter("");
          return;
        }
      }
      setLeads(await loadLeads());
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const openOutreach = async (lead: LeadRow) => {
    setOutreachLead(lead);
    setLeadActivities([]);
    try {
      const res = await fetch(`/api/activities?leadId=${lead.id}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setLeadActivities(json.activities || []);
    } catch {
      // ActivityTimeline will show empty state if activities fail to load.
    }
  };

  const refreshOutreach = async () => {
    if (!outreachLead) return;
    try {
      const res = await fetch(`/api/activities?leadId=${outreachLead.id}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setLeadActivities(json.activities || []);
      setLeads(await loadLeads());
    } catch {
      // Ignore transient refresh failure.
    }
  };

  const openConvert = (lead: LeadRow) => {
    setConvertLead(lead);
    setEnqContactId("");
    setEnqTitle(`${lead.companyName} — New Enquiry`);
    const profile = savedSalesProfile(lead.profile);
    setEnqService(profile?.service || "");
    setEnqReq(profile?.agreedScope || lead.notes || "");
    setEnqAmount(profile?.quotedAmount != null ? String(profile.quotedAmount) : "");
    setEnqDate("");
    setConvertError(null);
  };

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertLead || conversionPending.current) return;
    conversionPending.current = true;
    setConverting(true);
    setConvertError(null);
    try {
      const res = await fetch(`/api/leads/${convertLead.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contactId: enqContactId || null,
          title: enqTitle,
          service: enqService,
          requirement: enqReq,
          quotedAmount: enqAmount ? Number(enqAmount) : null,
          currency: "INR",
          expectedDecisionDate: enqDate || null,
          ownerId: convertLead.assignedStaffId || user?.id,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setConvertError(json.error || "Conversion failed.");
        return;
      }
      celebrate("lead");
      setConvertLead(null);
      router.push(`/enquiries/${json.enquiry.id}`);
    } catch {
      setConvertError("Network error.");
    } finally {
      conversionPending.current = false;
      setConverting(false);
    }
  };

  const moveLead = async (lead: LeadRow, nextStatus: LeadRow["status"]) => {
    if (stagePending.current) return;
    stagePending.current = true;
    setMovingId(lead.id); setLoadError(null);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: nextStatus }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unable to update lead stage.");
      setLeads(await loadLeads());
    } catch (error) { setLoadError(error instanceof Error ? error.message : "Unable to update lead stage."); }
    finally { stagePending.current = false; setMovingId(null); }
  };

  const canMoveLead = (lead: LeadRow) =>
    canWrite && movingId === null && canEditWork(user, lead.assignedStaffId);

  const handleLeadDragStart = (event: DragEvent<HTMLElement>, lead: LeadRow) => {
    if (!canMoveLead(lead)) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData("text/plain", lead.id);
    event.dataTransfer.effectAllowed = "move";
    setDraggedLeadId(lead.id);
  };

  const handleLeadDragOver = (event: DragEvent<HTMLElement>, status: LeadRow["status"]) => {
    const draggedLead = leads.find(lead => lead.id === draggedLeadId);
    if (draggedLead && canMoveLead(draggedLead)) {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setDragOverStatus(status);
    }
  };

  const handleLeadDrop = (event: DragEvent<HTMLElement>, status: LeadRow["status"]) => {
    event.preventDefault();
    const leadId = event.dataTransfer.getData("text/plain") || draggedLeadId;
    const lead = leads.find(row => row.id === leadId);
    setDraggedLeadId(null);
    setDragOverStatus(null);
    if (!lead || !canMoveLead(lead) || leadPipelineStage(lead.status) === status) return;
    void moveLead(lead, status);
  };

  const handleLeadKeyDown = (event: KeyboardEvent<HTMLElement>, lead: LeadRow) => {
    if (event.target !== event.currentTarget || !canMoveLead(lead)) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const currentIndex = LEAD_PIPELINE.findIndex(stage => stage.key === leadPipelineStage(lead.status));
    if (currentIndex < 0) return;
    const nextIndex = Math.max(0, Math.min(LEAD_PIPELINE.length - 1, currentIndex + (event.key === "ArrowRight" ? 1 : -1)));
    if (nextIndex === currentIndex) return;
    event.preventDefault();
    void moveLead(lead, LEAD_PIPELINE[nextIndex].key);
  };

  const handleLeadDragEnd = () => {
    setDraggedLeadId(null);
    setDragOverStatus(null);
  };

  const countBaseLeads = viewMode === "pipeline"
    ? leads.filter(lead => lead.status !== "CONVERTED" && (!statusFilter || leadPipelineStage(lead.status) === statusFilter))
    : leads;
  const leadCategoryCounts: Record<string, number> = {};
  let leadUncategorizedCount = 0;
  const leadCategoryMap = new Map<string, string[]>();
  for (const lead of leads) {
    const serviceText = savedSalesProfile(lead.profile)?.service || "";
    const matched = matchCategoryIds(serviceText, catalogCategories);
    leadCategoryMap.set(lead.id, matched);
  }
  for (const lead of countBaseLeads) {
    const matched = leadCategoryMap.get(lead.id) ?? [];
    if (matched.length === 0) leadUncategorizedCount++;
    else for (const cid of matched) leadCategoryCounts[cid] = (leadCategoryCounts[cid] ?? 0) + 1;
  }
  const effectiveLeadCategory =
    categoryFilter !== "all" && categoryFilter !== UNCATEGORIZED_PIPELINE && !catalogCategories.some(c => c.id === categoryFilter)
      ? "all"
      : categoryFilter;
  const filterLeadByCategory = (lead: LeadRow, target: string) => {
    if (target === "all") return true;
    const matched = leadCategoryMap.get(lead.id) ?? [];
    return target === UNCATEGORIZED_PIPELINE ? matched.length === 0 : matched.includes(target);
  };
  const visibleLeads = leads.filter(lead => filterLeadByCategory(lead, effectiveLeadCategory));
  const leadSections = catalogCategories.length > 0 && effectiveLeadCategory === "all"
    ? [
        ...catalogCategories.map(cat => ({ id: cat.id, name: cat.name, items: countBaseLeads.filter(l => filterLeadByCategory(l, cat.id)) })),
        ...(leadUncategorizedCount > 0 ? [{ id: UNCATEGORIZED_PIPELINE, name: "Uncategorized", items: countBaseLeads.filter(l => filterLeadByCategory(l, UNCATEGORIZED_PIPELINE)) }] : []),
      ]
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Leads<PageHelp page="leads" /></h1>
          <p className="text-sm text-slate-500">
            New → Proposal Send → Qualified → Quotation. Send a lead to the Enquiry Pipeline when ready.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AddPageRecordsToCampaign type="lead" />
          {canWrite && <button type="button" onClick={openCreate} disabled={limit.atLimit} title={limit.limitTitle} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-4 w-4" />Add Lead</button>}
        </div>

      </div>

      <PlanLimitBanner {...limit} resource="Lead" />

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search leads"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search company, contact, phone..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Statuses</option>
          <option value="NEW">New</option>
          <option value="PROPOSAL_SENT">Proposal Send</option>
          <option value="QUALIFIED">Qualified</option>
          <option value="QUOTATION">Quotation</option>
          <option value="CONVERTED">Converted</option>
        </select>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">All Sources</option>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      <RecordLocations title="Lead" loading={loading} records={leads.filter(lead => viewMode !== "pipeline" || LEAD_PIPELINE.some(column => (!statusFilter || column.key === statusFilter) && column.key === leadPipelineStage(lead.status))).map(lead => {
        const savedLocation = savedProfileLocation(lead.profile);
        return { id: lead.id, name: lead.companyName, location: lead.company && hasCoordinates(lead.company) ? lead.company : savedLocation ?? {}, href: lead.companyId ? `/companies/${lead.companyId}` : undefined };
      })} />

      <div className="flex gap-2">
        <button type="button" onClick={() => setViewMode("pipeline")} className={`rounded-lg px-4 py-2 text-xs font-semibold ${viewMode === "pipeline" ? "bg-indigo-600 text-white" : "bg-white text-slate-600"}`}>Pipeline</button>
        <button type="button" onClick={() => setViewMode("list")} className={`rounded-lg px-4 py-2 text-xs font-semibold ${viewMode === "list" ? "bg-indigo-600 text-white" : "bg-white text-slate-600"}`}>List & History</button>
      </div>
      <CategoryPipelineTabs
        categories={catalogCategories}
        activeId={effectiveLeadCategory}
        onChange={setCategoryFilter}
        counts={leadCategoryCounts}
        totalCount={countBaseLeads.length}
        uncategorizedCount={leadUncategorizedCount}
      />
      {viewMode === "pipeline" ? <>
        {loadError && <p role="alert" className="text-sm text-rose-600">{loadError}</p>}
        <p className="text-xs text-slate-500">Drag lead cards between stages, or focus a card and use the left/right arrow keys.</p>
        {loading ? <p className="text-sm text-slate-500">Loading leads…</p> : leadSections ? (
          <div className="space-y-6">
            {leadSections.map(sec => (
              <div key={sec.id} className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold text-slate-800">{sec.name}</h2>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-600">{sec.items.length}</span>
                </div>
                <div className="flex gap-4 overflow-x-auto pb-4">
                  {LEAD_PIPELINE.filter((column) => !statusFilter || column.key === statusFilter).map((column) => {
                    const items = sec.items.filter((lead) => leadPipelineStage(lead.status) === column.key);
                    return <section
                      key={`${sec.id}-${column.key}`}
                      onDragOver={(event) => handleLeadDragOver(event, column.key)}
                      onDrop={(event) => handleLeadDrop(event, column.key)}
                      className={`w-72 shrink-0 space-y-3 rounded-2xl border p-3 transition-colors ${dragOverStatus === column.key ? "border-indigo-400 bg-indigo-50" : "border-slate-200 bg-slate-100/70"}`}
                    >
                      <h3 className="flex justify-between px-1 text-sm font-bold text-slate-700"><span>{column.label}</span><span>{items.length}</span></h3>
                      {items.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-400">{canWrite ? "Drop lead here" : "No leads"}</p>}
                      {items.map((lead) => {
                        const matchedNames = (leadCategoryMap.get(lead.id) ?? []).map(id => catalogCategories.find(c => c.id === id)?.name).filter(Boolean) as string[];
                        const canMove = canMoveLead(lead);
                        return <article
                          key={lead.id}
                          draggable={canMove}
                          tabIndex={canMove ? 0 : undefined}
                          aria-label={`${lead.companyName}, ${column.label} stage. Use left or right arrow keys to move stages.`}
                          aria-keyshortcuts={canMove ? "ArrowLeft ArrowRight" : undefined}
                          onDragStart={(event) => handleLeadDragStart(event, lead)}
                          onDragEnd={handleLeadDragEnd}
                          onKeyDown={(event) => handleLeadKeyDown(event, lead)}
                          className={`space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs ${canMove ? "cursor-grab focus:outline-none focus:ring-2 focus:ring-indigo-500 active:cursor-grabbing" : ""} ${draggedLeadId === lead.id ? "opacity-50" : ""}`}
                        >
                          <div className="flex items-start justify-between gap-2"><div><h4 className="text-sm font-bold text-slate-900">{lead.companyName}</h4><RecordDataStatus step="LEADS" recordId={lead.id} /><p className="text-xs text-slate-500">{lead.contactName}</p></div>{canMove && <GripVertical aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-300" />}</div>
                          {matchedNames.length > 0 && <div className="flex flex-wrap gap-1">{matchedNames.map(name => <span key={name} className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">{name}</span>)}</div>}
                          <p className="text-xs text-slate-600">{[lead.phone, ...savedExtraPhones(lead.profile), ...savedExtraPhones(lead.profile, "extraWhatsapps").map(phone => `WhatsApp ${phone}`), lead.email, ...savedExtraPhones(lead.profile, "extraEmails")].filter(Boolean).join(" · ")}</p>
                          <p className="text-xs text-slate-500">{lead.source} · {lead.assignedStaff?.name || "Unassigned"}</p>
                          <div className="flex flex-wrap gap-2">
                            <WorkflowActions step="LEADS" recordId={lead.id} />
                            <PipelineRemoveButton resource="leads" id={lead.id} name={lead.companyName} onRemoved={() => setLeads(rows => rows.filter(row => row.id !== lead.id))} />
                            <button type="button" onClick={() => { void openOutreach(lead); }} className="text-xs font-semibold text-slate-600">Outreach</button>
                            {canWrite && canEditWork(user, lead.assignedStaffId) && <button type="button" onClick={() => openEdit(lead)} className="text-xs font-semibold text-indigo-600">Edit</button>}
                            {canConvert && canEditWork(user, lead.assignedStaffId) && <button type="button" onClick={() => openConvert(lead)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">Go to Enquiry →</button>}
                          </div>
                        </article>;
                      })}
                    </section>;
                  })}
                  {statusFilter === "CONVERTED" && <p className="text-sm text-slate-500">Converted leads are available in List & History.</p>}
                </div>
              </div>
            ))}
          </div>
        ) : <div className="flex gap-4 overflow-x-auto pb-4">
          {LEAD_PIPELINE.filter((column) => !statusFilter || column.key === statusFilter).map((column) => {
            const items = visibleLeads.filter((lead) => leadPipelineStage(lead.status) === column.key);
            return <section
              key={`${effectiveLeadCategory}-${column.key}`}
              onDragOver={(event) => handleLeadDragOver(event, column.key)}
              onDrop={(event) => handleLeadDrop(event, column.key)}
              className={`w-72 shrink-0 space-y-3 rounded-2xl border p-3 transition-colors ${dragOverStatus === column.key ? "border-indigo-400 bg-indigo-50" : "border-slate-200 bg-slate-100/70"}`}
            >
              <h3 className="flex justify-between px-1 text-sm font-bold text-slate-700"><span>{column.label}</span><span>{items.length}</span></h3>
              {items.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-400">{canWrite ? "Drop lead here" : "No leads"}</p>}
              {items.map((lead) => {
                const matchedNames = (leadCategoryMap.get(lead.id) ?? []).map(id => catalogCategories.find(c => c.id === id)?.name).filter(Boolean) as string[];
                const canMove = canMoveLead(lead);
                return <article
                  key={lead.id}
                  draggable={canMove}
                  tabIndex={canMove ? 0 : undefined}
                  aria-label={`${lead.companyName}, ${column.label} stage. Use left or right arrow keys to move stages.`}
                  aria-keyshortcuts={canMove ? "ArrowLeft ArrowRight" : undefined}
                  onDragStart={(event) => handleLeadDragStart(event, lead)}
                  onDragEnd={handleLeadDragEnd}
                  onKeyDown={(event) => handleLeadKeyDown(event, lead)}
                  className={`space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs ${canMove ? "cursor-grab focus:outline-none focus:ring-2 focus:ring-indigo-500 active:cursor-grabbing" : ""} ${draggedLeadId === lead.id ? "opacity-50" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2"><div><h4 className="text-sm font-bold text-slate-900">{lead.companyName}</h4><RecordDataStatus step="LEADS" recordId={lead.id} /><p className="text-xs text-slate-500">{lead.contactName}</p></div>{canMove && <GripVertical aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-300" />}</div>
                  {matchedNames.length > 0 && <div className="flex flex-wrap gap-1">{matchedNames.map(name => <span key={name} className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">{name}</span>)}</div>}
                  <p className="text-xs text-slate-600">{[lead.phone, ...savedExtraPhones(lead.profile), ...savedExtraPhones(lead.profile, "extraWhatsapps").map(phone => `WhatsApp ${phone}`), lead.email, ...savedExtraPhones(lead.profile, "extraEmails")].filter(Boolean).join(" · ")}</p>
                  <p className="text-xs text-slate-500">{lead.source} · {lead.assignedStaff?.name || "Unassigned"}</p>
                  <div className="flex flex-wrap gap-2">
                    <WorkflowActions step="LEADS" recordId={lead.id} />
                    <PipelineRemoveButton resource="leads" id={lead.id} name={lead.companyName} onRemoved={() => setLeads(rows => rows.filter(row => row.id !== lead.id))} />
                    <button type="button" onClick={() => { void openOutreach(lead); }} className="text-xs font-semibold text-slate-600">Outreach</button>
                    {canWrite && canEditWork(user, lead.assignedStaffId) && <button type="button" onClick={() => openEdit(lead)} className="text-xs font-semibold text-indigo-600">Edit</button>}
                    {canConvert && canEditWork(user, lead.assignedStaffId) && <button type="button" onClick={() => openConvert(lead)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">Go to Enquiry →</button>}
                  </div>
                </article>;
              })}
            </section>;
          })}
          {statusFilter === "CONVERTED" && <p className="text-sm text-slate-500">Converted leads are available in List & History.</p>}
        </div>}
      </> : (
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Prospect</th>
                <th className="px-5 py-3.5">Source & Owner</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5">Outreach</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-slate-400">
                    Loading leads...
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-rose-600" role="alert">
                    <p>{loadError}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setLoading(true);
                        loadLeads()
                          .then((loadedLeads) => {
                            setLeads(loadedLeads);
                            setLoadError(null);
                          })
                          .catch((error: unknown) => {
                            setLeads([]);
                            setLoadError(error instanceof Error ? error.message : "Unable to load leads.");
                          })
                          .finally(() => setLoading(false));
                      }}
                      className="mt-2 font-semibold underline"
                    >
                      Retry
                    </button>
                  </td>
                </tr>
              ) : visibleLeads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-slate-500">
                    <Sparkles className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    No leads found.
                  </td>
                </tr>
              ) : (
                visibleLeads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">{lead.companyName}</div><RecordDataStatus step="LEADS" recordId={lead.id} />
                      <div className="text-xs text-slate-600">
                        {lead.contactName}
                        {lead.jobTitle ? ` • ${lead.jobTitle}` : ""}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-500">
                        {lead.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {lead.phone}
                          </span>
                        )}
                        {[...savedExtraPhones(lead.profile), ...savedExtraPhones(lead.profile, "extraWhatsapps").map(phone => `WhatsApp ${phone}`)].map(phone => (
                          <span key={phone} className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {phone}
                          </span>
                        ))}
                        {lead.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3" />
                            {lead.email}
                          </span>
                        )}
                        {savedExtraPhones(lead.profile, "extraEmails").map(email => (
                          <span key={email} className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3" />
                            {email}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <div className="font-medium text-slate-800">{lead.source}</div>
                      {canAssign ? (
                        <select
                          value={lead.assignedStaffId || ""}
                          onChange={async (e) => {
                            if (!e.target.value) return;
                            setLoadError(null);
                            try {
                              const res = await fetch("/api/assignments", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  targetType: "LEAD",
                                  targetId: lead.id,
                                  assignedToId: e.target.value,
                                }),
                              });
                              const json = await res.json().catch(() => ({}));
                              if (!res.ok) throw new Error(json.error || "Failed to reassign lead.");
                              setLeads(await loadLeads());
                            } catch (err) {
                              setLoadError(err instanceof Error ? err.message : "Failed to reassign lead.");
                            }
                          }}
                          className="mt-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700"
                        >
                          <option value="">Unassigned</option>
                          {staff.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}{s.onLeave ? " (On Leave)" : ""}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <div className="text-slate-500">
                          {lead.assignedStaff?.name || "Unassigned"}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          STATUS_BADGE[lead.status]
                        }`}
                      >
                        {lead.status}
                      </span>
                      {lead.convertedEnquiry && (
                        <div className="mt-1">
                          <Link
                            href={`/enquiries/${lead.convertedEnquiry.id}`}
                            className="text-[11px] font-medium text-indigo-600 hover:underline"
                          >
                            View Enquiry →
                          </Link>
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-500">
                      <div>{lead._count.activities} activities</div>
                      {lead.lastOutreachAt && (
                        <div className="text-[11px]">
                          Last: {formatDateTime(lead.lastOutreachAt)}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {lead.status !== "CONVERTED" && <WorkflowActions step="LEADS" recordId={lead.id} />}
                        <PipelineRemoveButton resource="leads" id={lead.id} name={lead.companyName} onRemoved={() => setLeads(rows => rows.filter(row => row.id !== lead.id))} />
                        <button
                          type="button"
                          onClick={() => openOutreach(lead)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <MessageSquarePlus className="h-3.5 w-3.5" />
                          Outreach
                        </button>
                        {canWrite && canEditWork(user, lead.assignedStaffId) && lead.status !== "CONVERTED" && (
                          <button
                            type="button"
                            onClick={() => openEdit(lead)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                            aria-label="Edit lead"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        {canConvert && canEditWork(user, lead.assignedStaffId) && lead.status !== "CONVERTED" && (
                          <button
                            type="button"
                            onClick={() => openConvert(lead)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <ArrowRightCircle className="h-3.5 w-3.5" />
                            Go to Enquiry
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      <DashboardCalendar step="LEADS" />

      {/* Add/Edit Lead Modal */}
      <Modal
        open={modalOpen}
        onClose={() => { if (!submitting) setModalOpen(false); }}
        title={editing ? "Edit Lead" : "Add Lead"}
        subtitle={hasLocationStep ? "Step 1: Lead details · Step 2: Full location" : undefined}
      >
        <form onSubmit={handleSaveLead} className="space-y-4">
          <FormScanner fields={hasLocationStep ? [...LEAD_SCAN_FIELDS, "address", "state", "postalCode", "country"] : LEAD_SCAN_FIELDS} values={{ companyName, contactName, jobTitle, phone, whatsappNumber, email, industry, ...(hasLocationStep ? location : { city }) }} onApply={scan => {
            if (scan.companyName) setCompanyName(scan.companyName);
            if (scan.contactName) setContactName(scan.contactName);
            if (scan.jobTitle) setJobTitle(scan.jobTitle);
            if (scan.phone) setPhone(scan.phone);
            if (scan.whatsappNumber) setWhatsappNumber(scan.whatsappNumber);
            if (scan.email) setEmail(scan.email);
            if (scan.city) setCity(scan.city);
            if (scan.industry) setIndustry(scan.industry);
            setLocation(current => ({
              ...current,
              ...(scan.address ? { address: scan.address } : {}),
              ...(scan.city ? { city: scan.city } : {}),
              ...(scan.state ? { state: scan.state } : {}),
              ...(scan.postalCode ? { postalCode: scan.postalCode } : {}),
              ...(scan.country ? { country: scan.country } : {}),
            }));
          }} />
          {hasLocationStep && <div className="flex gap-2 text-xs font-semibold"><span className={step === 1 ? "text-indigo-700" : "text-slate-400"}>1. Lead Details</span><span>→</span><span className={step === 2 ? "text-indigo-700" : "text-slate-400"}>2. Full Location</span></div>}
          {step === 1 ? <>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Company Name *
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Contact Name *
              </label>
              <input
                type="text"
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Phone</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">WhatsApp</label>
              <input
                type="text"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Job Title</label>
              <input
                type="text"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {!hasLocationStep && <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Industry</label>
              <input
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Source *</label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as LeadRow["status"])}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="NEW">New</option>
                <option value="PROPOSAL_SENT">Proposal Send</option>
                <option value="QUALIFIED">Qualified</option>
                <option value="QUOTATION">Quotation</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Assigned Staff
              </label>
              <select
                value={assignedStaffId}
                disabled={!canManageAllWork(user)}
                onChange={(e) => setAssignedStaffId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Unassigned</option>
                {staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}{s.onLeave ? " (On Leave)" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <ServicePicker value={leadServices} onChange={setLeadServices} required={false} />
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          </> : <LocationFields value={location} onChange={setLocation} />}
          {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            {step === 2 && <button type="button" disabled={submitting} onClick={() => { setFormError(null); setStep(1); }} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">Back</button>}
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
              {submitting ? "Saving..." : hasLocationStep && step === 1 ? "Next: Add Location" : "Save Lead"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Outreach Activity Modal */}
      <Modal
        open={Boolean(outreachLead)}
        onClose={() => setOutreachLead(null)}
        title={outreachLead ? `Outreach: ${outreachLead.companyName}` : ""}
        subtitle={outreachLead ? `Contact: ${outreachLead.contactName}` : undefined}
        maxWidth="xl"
      >
        {outreachLead && (
          <ActivityTimeline
            activities={leadActivities}
            leadId={outreachLead.id}
            onActivityAdded={refreshOutreach}
            canWrite={canWriteActivity && canEditWork(user, outreachLead.assignedStaffId)}
          />
        )}
      </Modal>

      {/* Convert Lead to Enquiry Modal */}
      <Modal
        open={Boolean(convertLead)}
        onClose={() => { if (!converting) setConvertLead(null); }}
        title="Convert Lead to Enquiry"
        subtitle={
          convertLead
            ? `Creates/links Company "${convertLead.companyName}", Contact "${convertLead.contactName}", and opens an Enquiry in NEW stage.`
            : undefined
        }
      >
        <form onSubmit={handleConvert} className="space-y-4">
          {convertLead?.companyId && <CompanyContactSelect companyId={convertLead.companyId} value={enqContactId} onChange={setEnqContactId} emptyLabel={`Use lead contact: ${convertLead.contactName}`} />}
          <FormScanner fields={ENQUIRY_SCAN_FIELDS.filter(field => field !== "companyName")} values={{ title: enqTitle, service: enqService, requirement: enqReq, quotedAmount: enqAmount, expectedDecisionDate: enqDate }} onApply={scan => {
            if (scan.title) setEnqTitle(scan.title);
            if (scan.service) setEnqService(scan.service);
            if (scan.requirement) setEnqReq(scan.requirement);
            if (scan.quotedAmount) setEnqAmount(scan.quotedAmount);
            if (scan.expectedDecisionDate) setEnqDate(scan.expectedDecisionDate);
          }} />
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Enquiry Title *
            </label>
            <input
              type="text"
              value={enqTitle}
              onChange={(e) => setEnqTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              required
            />
          </div>
          <div>
            <ServicePicker value={enqService} onChange={setEnqService} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Requirement *
            </label>
            <textarea
              rows={3}
              value={enqReq}
              onChange={(e) => setEnqReq(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              required
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Estimated Quote (INR)
              </label>
              <input
                type="number"
                min={0}
                value={enqAmount}
                onChange={(e) => setEnqAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Expected Decision Date
              </label>
              <input
                type="date"
                value={enqDate}
                onChange={(e) => setEnqDate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          {convertError && <p className="text-xs font-medium text-rose-600">{convertError}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setConvertLead(null)}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={converting}
              className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {converting ? "Converting..." : "Go to Enquiry"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
