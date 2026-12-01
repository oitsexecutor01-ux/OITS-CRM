"use client";

import { useCallback, useEffect, useState } from "react";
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
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { ActivityTimeline, type ActivityItem } from "@/components/ActivityTimeline";
import { useAuth } from "@/components/AppShell";
import { canEditWork, canManageAllWork } from "@/lib/work-permissions";
import { hasPermission } from "@/lib/rbac";
import { LEAD_SOURCES, formatDateTime } from "@/lib/utils";

interface LeadRow {
  id: string;
  companyName: string;
  contactName: string;
  jobTitle?: string | null;
  email?: string | null;
  phone?: string | null;
  whatsappNumber?: string | null;
  city?: string | null;
  industry?: string | null;
  source: string;
  status: "NEW" | "CONTACTED" | "QUALIFIED" | "UNQUALIFIED" | "CONVERTED";
  notes?: string | null;
  lastOutreachAt?: string | null;
  assignedStaffId?: string | null;
  assignedStaff?: { id: string; name: string } | null;
  convertedEnquiry?: { id: string; title: string; stage: string } | null;
  _count: { activities: number };
}

const STATUS_BADGE: Record<LeadRow["status"], string> = {
  NEW: "bg-slate-100 text-slate-700",
  CONTACTED: "bg-sky-50 text-sky-700",
  QUALIFIED: "bg-indigo-50 text-indigo-700",
  UNQUALIFIED: "bg-rose-50 text-rose-700",
  CONVERTED: "bg-emerald-50 text-emerald-700",
};

export default function LeadsPage() {
  const router = useRouter();
  const { user } = useAuth();
  const canWrite = user ? hasPermission(user.role, "leads:write") : false;
  const canConvert = user ? hasPermission(user.role, "leads:convert") : false;
  const canAssign = user ? hasPermission(user.role, "assignments:manage") : false;
  const canWriteActivity = user ? hasPermission(user.role, "activities:write") : false;

  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");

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
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Outreach / Activity modal
  const [outreachLead, setOutreachLead] = useState<LeadRow | null>(null);
  const [leadActivities, setLeadActivities] = useState<ActivityItem[]>([]);

  // Convert to Enquiry modal
  const [convertLead, setConvertLead] = useState<LeadRow | null>(null);
  const [enqTitle, setEnqTitle] = useState("");
  const [enqService, setEnqService] = useState("");
  const [enqReq, setEnqReq] = useState("");
  const [enqAmount, setEnqAmount] = useState("");
  const [enqDate, setEnqDate] = useState("");
  const [converting, setConverting] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);

  const loadLeads = useCallback(async () => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (statusFilter) params.set("status", statusFilter);
    if (sourceFilter) params.set("source", sourceFilter);
    const res = await fetch(`/api/leads?${params.toString()}`);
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

  useEffect(() => {
    let active = true;
    loadLeads()
      .then((loadedLeads) => {
        if (!active) return;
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
    setStatus(l.status);
    setAssignedStaffId(l.assignedStaffId || "");
    setNotes(l.notes || "");
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError(null);
    try {
      const url = editing ? `/api/leads/${editing.id}` : "/api/leads";
      const method = editing ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName,
          contactName,
          jobTitle: jobTitle || null,
          phone: phone || null,
          whatsappNumber: whatsappNumber || null,
          email: email || null,
          city: city || null,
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
      loadLeads();
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  const openOutreach = async (lead: LeadRow) => {
    setOutreachLead(lead);
    const res = await fetch(`/api/activities?leadId=${lead.id}`);
    const json = await res.json();
    setLeadActivities(json.activities || []);
  };

  const refreshOutreach = async () => {
    if (!outreachLead) return;
    const res = await fetch(`/api/activities?leadId=${outreachLead.id}`);
    const json = await res.json();
    setLeadActivities(json.activities || []);
    loadLeads();
  };

  const openConvert = (lead: LeadRow) => {
    setConvertLead(lead);
    setEnqTitle(`${lead.companyName} — New Enquiry`);
    setEnqService("CRM / Web Development");
    setEnqReq(lead.notes || "Requirement gathered during lead outreach.");
    setEnqAmount("");
    setEnqDate("");
    setConvertError(null);
  };

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertLead) return;
    setConverting(true);
    setConvertError(null);
    try {
      const res = await fetch(`/api/leads/${convertLead.id}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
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
      setConvertLead(null);
      router.push(`/enquiries/${json.enquiry.id}`);
    } catch {
      setConvertError("Network error.");
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Data Collection & Leads</h1>
          <p className="text-sm text-slate-500">
            Capture prospects, log outreach activity, and convert qualified leads into enquiries.
          </p>
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 transition"
          >
            <Plus className="h-4 w-4" />
            Add Lead
          </button>
        )}
      </div>

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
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
          <option value="CONTACTED">Contacted</option>
          <option value="QUALIFIED">Qualified</option>
          <option value="UNQUALIFIED">Unqualified</option>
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
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-slate-500">
                    <Sparkles className="mx-auto mb-2 h-8 w-8 text-slate-300" />
                    No leads found.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-slate-900">{lead.companyName}</div>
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
                        {lead.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3" />
                            {lead.email}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <div className="font-medium text-slate-800">{lead.source}</div>
                      {canAssign ? (
                        <select
                          value={lead.assignedStaffId || ""}
                          onChange={async (e) => {
                            if (!e.target.value) return;
                            await fetch("/api/assignments", {
                              method: "POST",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({
                                targetType: "LEAD",
                                targetId: lead.id,
                                assignedToId: e.target.value,
                              }),
                            });
                            loadLeads();
                          }}
                          className="mt-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700"
                        >
                          <option value="">Unassigned</option>
                          {staff.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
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
                            Convert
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

      {/* Add/Edit Lead Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit Lead" : "New Prospect Lead"}
      >
        <form onSubmit={handleSaveLead} className="space-y-4">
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
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">City</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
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
                <option value="CONTACTED">Contacted</option>
                <option value="QUALIFIED">Qualified</option>
                <option value="UNQUALIFIED">Unqualified</option>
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
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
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
              {submitting ? "Saving..." : "Save Lead"}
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
        onClose={() => setConvertLead(null)}
        title="Convert Lead to Enquiry"
        subtitle={
          convertLead
            ? `Creates/links Company "${convertLead.companyName}", Contact "${convertLead.contactName}", and opens an Enquiry in NEW stage.`
            : undefined
        }
      >
        <form onSubmit={handleConvert} className="space-y-4">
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
            <label className="mb-1 block text-xs font-semibold text-slate-700">Service *</label>
            <input
              type="text"
              value={enqService}
              onChange={(e) => setEnqService(e.target.value)}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              required
            />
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
              {converting ? "Converting..." : "Convert to Enquiry"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
