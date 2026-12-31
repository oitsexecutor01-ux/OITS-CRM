"use client";

import { useLiveRefresh } from "@/components/RealtimeProvider";

import { PageHelp } from "@/components/PageHelp";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ClipboardCheck,
  Search,
  Building2,
  User,
  Calendar,
  Phone,
  Mail,
  History,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { useAuth } from "@/components/AppShell";
import { canEditWork } from "@/lib/work-permissions";
import { hasUserPermission } from "@/lib/rbac";
import { formatDate, formatDateTime } from "@/lib/utils";

interface HandoffRow {
  id: string;
  status: "PENDING_HANDOFF" | "IN_PROGRESS" | "ON_HOLD" | "COMPLETED";
  agreedScope: string;
  acceptedQuoteRef?: string | null;
  kickoffDate?: string | null;
  targetDeliveryDate?: string | null;
  handoffNotes?: string | null;
  client: { id: string; clientCode: string; service: string };
  company: {
    id: string;
    name: string;
    city?: string | null;
    contacts: Array<{
      id: string;
      name: string;
      phone?: string | null;
      email?: string | null;
      isPrimary: boolean;
    }>;
  };
  enquiry?: { id: string; title: string } | null;
  primaryContact?: {
    id: string;
    name: string;
    phone?: string | null;
    email?: string | null;
  } | null;
  deliveryOwner?: { id: string; name: string } | null;
  history: Array<{
    id: string;
    status: string;
    note: string;
    createdAt: string;
    updatedBy: { name: string };
  }>;
}

const STATUS_BADGE: Record<HandoffRow["status"], string> = {
  PENDING_HANDOFF: "bg-amber-50 text-amber-700 border-amber-200",
  IN_PROGRESS: "bg-indigo-50 text-indigo-700 border-indigo-200",
  ON_HOLD: "bg-rose-50 text-rose-700 border-rose-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

export default function HandoffsPage() {
  const { user } = useAuth();
  const canWrite = user ? hasUserPermission(user, "handoffs:write") : false;
  const canAssign = user ? hasUserPermission(user, "handoffs:assign") : false;

  const [handoffs, setHandoffs] = useState<HandoffRow[]>([]);
  const [staff, setStaff] = useState<{ id: string; name: string; role: string; onLeave?: boolean }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Update Modal
  const [selected, setSelected] = useState<HandoffRow | null>(null);
  const [nextStatus, setNextStatus] = useState<HandoffRow["status"]>("IN_PROGRESS");
  const [nextOwnerId, setNextOwnerId] = useState("");
  const [handoffNotes, setHandoffNotes] = useState("");
  const [historyNote, setHistoryNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const searchSequence = useRef(0);
  const loadHandoffs = useCallback(async () => {
    const sequence = ++searchSequence.current;
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter) params.set("status", statusFilter);
      const res = await fetch(`/api/handoffs?${params.toString()}`, { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (sequence !== searchSequence.current) return;
      if (!res.ok) throw new Error(json.error || "Failed to load delivery handoffs.");
      setHandoffs(json.handoffs || []);
      setError(null);
    } catch (err) {
      if (sequence !== searchSequence.current) return;
      setError(err instanceof Error ? err.message : "Failed to load delivery handoffs.");
    } finally {
      if (sequence === searchSequence.current) setLoading(false);
    }
  }, [search, statusFilter]);
  useLiveRefresh(["handoffs", "clients", "team"], () => loadHandoffs());


  useEffect(() => {
    let active = true;
    const sequence = searchSequence;
    void Promise.resolve().then(() => { if (active) return loadHandoffs(); });
    fetch("/api/users")
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((d) => setStaff(d.users || []))
      .catch(() => {});
    return () => { active = false; sequence.current++; };
  }, [loadHandoffs]);

  const openUpdate = (h: HandoffRow) => {
    setSelected(h);
    setNextStatus(h.status);
    setNextOwnerId(h.deliveryOwner?.id || "");
    setHandoffNotes(h.handoffNotes || "");
    setHistoryNote("");
    setFormError(null);
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/handoffs/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: nextStatus,
          ...(canAssign ? { deliveryOwnerId: nextOwnerId || null } : {}),
          handoffNotes: handoffNotes || null,
          historyNote,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(json.error || "Failed to update handoff.");
        return;
      }
      setSelected(null);
      loadHandoffs();
    } catch {
      setFormError("Network error.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Delivery Handoffs<PageHelp page="handoffs" /></h1>
        <p className="text-sm text-slate-500">
          Track client onboarding, agreed scope, accepted quote references, contacts, and delivery progress.
        </p>
      </div>

      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            aria-label="Search handoffs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search client code, company, scope, quote ref..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-700"
        >
          <option value="">All Handoff Statuses</option>
          <option value="PENDING_HANDOFF">Pending Handoff</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="ON_HOLD">On Hold</option>
          <option value="COMPLETED">Completed</option>
        </select>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
          <button type="button" onClick={() => void loadHandoffs()} className="ml-3 font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="h-48 animate-pulse rounded-2xl border border-slate-200 bg-white" />
      ) : handoffs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-14 text-center">
          <ClipboardCheck className="mx-auto h-10 w-10 text-slate-300" />
          <p className="mt-2 text-sm font-medium text-slate-700">No delivery handoffs found</p>
        </div>
      ) : (
        <div className="space-y-4">
          {handoffs.map((h) => {
            const contact =
              h.primaryContact ||
              h.company.contacts.find((c) => c.isPrimary) ||
              h.company.contacts[0];
            return (
              <div
                key={h.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/clients/${h.client.id}`}
                        className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700"
                      >
                        {h.client.clientCode}
                      </Link>
                      <Link
                        href={`/companies/${h.company.id}`}
                        className="inline-flex items-center gap-1 text-base font-bold text-slate-900 hover:text-indigo-600"
                      >
                        <Building2 className="h-4 w-4 text-slate-400" />
                        {h.company.name}
                      </Link>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          STATUS_BADGE[h.status]
                        }`}
                      >
                        {h.status.replace("_", " ")}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>Service: {h.client.service}</span>
                      {h.acceptedQuoteRef && (
                        <span className="font-mono font-semibold text-indigo-700">
                          Quote: {h.acceptedQuoteRef}
                        </span>
                      )}
                      {h.enquiry && (
                        <Link
                          href={`/enquiries/${h.enquiry.id}`}
                          className="text-indigo-600 hover:underline"
                        >
                          Enquiry: {h.enquiry.title}
                        </Link>
                      )}
                    </div>
                  </div>

                  {canWrite && canEditWork(user, h.deliveryOwner?.id) && (
                    <button
                      type="button"
                      onClick={() => openUpdate(h)}
                      className="rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Update Progress & History
                    </button>
                  )}
                </div>

                <div className="rounded-xl bg-slate-50 p-3.5 text-sm text-slate-700">
                  <div className="text-xs font-semibold uppercase text-slate-500">Agreed Scope</div>
                  <p className="mt-1 whitespace-pre-wrap">{h.agreedScope}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5 text-slate-400" />
                      Delivery Owner: <strong>{h.deliveryOwner?.name || "Unassigned"}</strong>
                    </span>
                    {contact && (
                      <span className="inline-flex items-center gap-2">
                        Contact: <strong>{contact.name}</strong>
                        {contact.phone && (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3" />
                            {contact.phone}
                          </span>
                        )}
                        {contact.email && (
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3" />
                            {contact.email}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      Kickoff: {formatDate(h.kickoffDate)}
                    </span>
                    <span>Target: {formatDate(h.targetDeliveryDate)}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(selected)}
        onClose={() => { if (!submitting) setSelected(null); }}
        title={selected ? `Handoff: ${selected.company.name} (${selected.client.clientCode})` : ""}
        maxWidth="xl"
      >
        {selected && (
          <div className="space-y-5">
            <form onSubmit={handleUpdate} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Handoff Status
                  </label>
                  <select
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value as HandoffRow["status"])}
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  >
                    <option value="PENDING_HANDOFF">Pending Handoff</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="ON_HOLD">On Hold</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                </div>
                {canAssign && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Delivery Owner
                    </label>
                    <select
                      value={nextOwnerId}
                      onChange={(e) => setNextOwnerId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    >
                      <option value="">Unassigned</option>
                      {staff.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}{s.onLeave ? " (On Leave)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Handoff Notes
                </label>
                <textarea
                  rows={2}
                  value={handoffNotes}
                  onChange={(e) => setHandoffNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Progress Update Note (recorded in handoff history) *
                </label>
                <input
                  type="text"
                  value={historyNote}
                  onChange={(e) => setHistoryNote(e.target.value)}
                  placeholder="e.g. Kickoff call completed, environment provisioned"
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  required
                />
              </div>

              {formError && <p className="text-xs font-medium text-rose-600">{formError}</p>}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {submitting ? "Updating..." : "Save Update"}
                </button>
              </div>
            </form>

            <div className="border-t border-slate-200 pt-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <History className="h-3.5 w-3.5" />
                Handoff History
              </div>
              {selected.history.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div className="flex justify-between font-semibold text-slate-700">
                    <span>
                      {item.status.replace("_", " ")} • {item.updatedBy.name}
                    </span>
                    <span className="text-slate-400">{formatDateTime(item.createdAt)}</span>
                  </div>
                  <p className="mt-1 text-slate-600">{item.note}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
