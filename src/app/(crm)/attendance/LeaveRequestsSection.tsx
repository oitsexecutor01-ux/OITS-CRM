"use client";

import { useState } from "react";
import { CalendarOff, Check, X } from "lucide-react";
import { Modal } from "@/components/Modal";
import {
  LEAVE_TYPE_LABELS,
  SELECTABLE_LEAVE_TYPES,
  type LeaveRequestRecord,
  type LeaveType,
} from "@/lib/leave-requests";
import { attendanceDate } from "@/lib/attendance";

interface LeaveRequestsSectionProps {
  requests: LeaveRequestRecord[];
  loading: boolean;
  teamAccess: boolean;
  currentUserId?: string;
  modalOpen: boolean;
  onCloseModal: () => void;
  onOpenModal: () => void;
  onChanged: () => Promise<void> | void;
}

export function LeaveRequestsSection({
  requests,
  loading,
  teamAccess,
  currentUserId,
  modalOpen,
  onCloseModal,
  onOpenModal,
  onChanged,
}: LeaveRequestsSectionProps) {
  const [leaveType, setLeaveType] = useState<LeaveType>("CASUAL");
  const [startDate, setStartDate] = useState(() => attendanceDate());
  const [endDate, setEndDate] = useState(() => attendanceDate());
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("12:00");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState("");

  async function submitLeave(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setFormError("");
    try {
      const today = attendanceDate();
      const res = await fetch("/api/attendance/leave", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          leaveType,
          startDate: leaveType === "HOUR_LEAVE" ? today : startDate,
          endDate: leaveType === "HOUR_LEAVE" ? today : endDate,
          ...(leaveType === "HOUR_LEAVE" ? { startTime, endTime } : {}),
          reason,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(json.error || "Unable to submit leave request.");
        return;
      }
      setReason("");
      onCloseModal();
      await onChanged();
    } catch {
      setFormError("Network error while submitting leave request.");
    } finally {
      setSubmitting(false);
    }
  }

  async function reviewLeave(id: string, status: "APPROVED" | "REJECTED") {
    if (reviewingId) return;
    setReviewingId(id);
    setReviewError("");
    try {
      const res = await fetch("/api/attendance/leave", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReviewError(json.error || "Unable to update leave request.");
        return;
      }
      await onChanged();
    } catch {
      setReviewError("Network error while updating leave request.");
    } finally {
      setReviewingId(null);
    }
  }

  const pendingCount = requests.filter((r) => r.status === "PENDING").length;

  return (
    <>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="flex items-center gap-2 font-semibold text-slate-900">
              <CalendarOff className="h-5 w-5 text-amber-600" />
              Leave Requests
              {pendingCount > 0 && (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                  {pendingCount} Pending
                </span>
              )}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {teamAccess
                ? "Review team leave requests or apply for your own leave. Approved leave shows across Tasks, Regular Tasks, Leads, Handoffs, and Chat."
                : "Apply for leave and track approval status."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const today = attendanceDate();
              setStartDate(today);
              setEndDate(today);
              setFormError("");
              onOpenModal();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            <CalendarOff className="h-4 w-4" />
            Request Leave
          </button>
        </div>

        {reviewError && (
          <p role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {reviewError}
          </p>
        )}

        {loading ? (
          <p className="py-6 text-center text-sm text-slate-400">Loading leave requests…</p>
        ) : requests.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">No leave requests yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {requests.slice(0, 20).map((req) => (
              <li key={req.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {req.userId === currentUserId ? "You" : req.userName}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                      {LEAVE_TYPE_LABELS[req.leaveType]}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        req.status === "APPROVED"
                          ? "bg-emerald-50 text-emerald-700"
                          : req.status === "REJECTED"
                          ? "bg-rose-50 text-rose-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {req.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">
                    {req.startDate === req.endDate ? req.startDate : `${req.startDate} to ${req.endDate}`}
                    {req.startTime && req.endTime ? ` (${req.startTime}–${req.endTime} IST)` : ""} · {req.reason}
                  </p>
                  {req.reviewedByName && (
                    <p className="text-[11px] text-slate-400">
                      Reviewed by {req.reviewedByName}
                      {req.reviewNote ? ` · ${req.reviewNote}` : ""}
                    </p>
                  )}
                </div>

                {teamAccess && req.status === "PENDING" && (
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={reviewingId === req.id}
                      onClick={() => void reviewLeave(req.id, "APPROVED")}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={reviewingId === req.id}
                      onClick={() => void reviewLeave(req.id, "REJECTED")}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal
        open={modalOpen}
        onClose={() => { if (!submitting) onCloseModal(); }}
        title="Request Leave"
        subtitle="Submit a leave request for manager review."
        maxWidth="md"
      >
        <form onSubmit={submitLeave} className="space-y-4">
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Leave Type
            <select
              value={leaveType}
              onChange={(e) => {
                const next = e.target.value as LeaveType;
                setLeaveType(next);
                if (next === "HOUR_LEAVE") setEndDate(startDate);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
              disabled={submitting}
            >
              {SELECTABLE_LEAVE_TYPES.map((type) => (
                <option key={type} value={type}>{LEAVE_TYPE_LABELS[type]}</option>
              ))}
            </select>
          </label>
          {leaveType === "HOUR_LEAVE" ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                From Time (IST) *
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
                  required
                  disabled={submitting}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                To Time (IST) *
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
                  required
                  disabled={submitting}
                />
              </label>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                From Date *
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (e.target.value > endDate) setEndDate(e.target.value);
                  }}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
                  required
                  disabled={submitting}
                />
              </label>
              <label className="grid gap-1 text-xs font-semibold text-slate-700">
                To Date *
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
                  required
                  disabled={submitting}
                />
              </label>
            </div>
          )}
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Reason *
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Briefly explain the reason for leave…"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
              required
              minLength={3}
              disabled={submitting}
            />
          </label>
          {formError && <p role="alert" className="text-xs font-medium text-rose-600">{formError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onCloseModal}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Submitting…" : "Submit Request"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
