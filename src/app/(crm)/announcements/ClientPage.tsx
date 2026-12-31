"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Megaphone,
  Calendar,
  Clock,
  Users,
  Pin,
  Pencil,
  Trash2,
  CheckCircle2,
  Plus,
  Settings2,
  Sparkles,
  RefreshCw,
} from "lucide-react";
import { toast } from "react-toastify";
import { useLiveRefresh } from "@/components/RealtimeProvider";
import {
  FOUNDER_ANNOUNCEMENT_CATEGORIES,
  formatHHmm12h,
  type FounderAnnouncementAudienceValue,
  type FounderAnnouncementCategoryValue,
} from "@/lib/founder-announcements";

type StaffMember = {
  id: string;
  name: string;
  email: string;
  role: string;
  orgRole?: string | null;
  roleTitle?: string | null;
  departmentName?: string | null;
};

type AcknowledgedUser = {
  id: string;
  name: string;
  email: string;
  acknowledgedAt: string;
};

type AnnouncementItem = {
  id: string;
  category: FounderAnnouncementCategoryValue;
  title: string;
  message: string;
  audience: FounderAnnouncementAudienceValue;
  startsAt: string;
  endsAt: string;
  showMorningPopup: boolean;
  showEveningPopup: boolean;
  morningTime: string | null;
  eveningTime: string | null;
  requireAckBeforeCheckIn: boolean;
  isPinned: boolean;
  createdBy: { id: string; name: string; roleTitle: string | null };
  createdAt: string;
  targets: Array<{ id: string; name: string; email: string; departmentName: string | null }>;
  acknowledgedCount: number;
  acknowledgedUsers: AcknowledgedUser[];
  recipientCount: number;
  isAcknowledgedAny: boolean;
  isAcknowledgedForSlot: boolean;
  activeSlot: { slotKey: string; slotLabel: "MORNING" | "EVENING"; triggerTime: string } | null;
  status: "ACTIVE" | "SCHEDULED" | "EXPIRED";
};

function toLocalDatetimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultWeekRange() {
  const start = new Date();
  start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
  end.setHours(23, 59, 0, 0);
  return { startsAt: toLocalDatetimeInput(start), endsAt: toLocalDatetimeInput(end) };
}

function formatDateRange(startsAt: string, endsAt: string): string {
  const fmt = (iso: string) =>
    new Date(iso).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  return `${fmt(startsAt)} → ${fmt(endsAt)}`;
}

export default function FounderAnnouncementsClientPage() {
  const [loading, setLoading] = useState(true);
  const [canManage, setCanManage] = useState(false);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [staffMembers, setStaffMembers] = useState<StaffMember[]>([]);
  const [activeCategory, setActiveCategory] = useState<"ALL" | FounderAnnouncementCategoryValue>("ALL");
  const [expandedAckId, setExpandedAckId] = useState<string | null>(null);

  // Admin default morning/evening time config
  const [morningTime, setMorningTime] = useState("09:00");
  const [eveningTime, setEveningTime] = useState("16:00");
  const [savingConfig, setSavingConfig] = useState(false);

  // Create / Edit form state
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [category, setCategory] = useState<FounderAnnouncementCategoryValue>("WEEKLY_PLAN");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [audience, setAudience] = useState<FounderAnnouncementAudienceValue>("ALL_STAFF");
  const [targetUserIds, setTargetUserIds] = useState<string[]>([]);
  const [staffSearch, setStaffSearch] = useState("");
  const initialRange = useMemo(() => defaultWeekRange(), []);
  const [startsAt, setStartsAt] = useState(initialRange.startsAt);
  const [endsAt, setEndsAt] = useState(initialRange.endsAt);
  const [showMorningPopup, setShowMorningPopup] = useState(true);
  const [showEveningPopup, setShowEveningPopup] = useState(true);
  const [customMorningTime, setCustomMorningTime] = useState("");
  const [customEveningTime, setCustomEveningTime] = useState("");
  const [requireAckBeforeCheckIn, setRequireAckBeforeCheckIn] = useState(true);
  const [isPinned, setIsPinned] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/founder-announcements", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to load announcements.");
      setCanManage(Boolean(data.canManage));
      setAnnouncements(data.announcements || []);
      setStaffMembers(data.staffMembers || []);
      if (data.config) {
        setMorningTime(data.config.morningTime || "09:00");
        setEveningTime(data.config.eveningTime || "16:00");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to load announcements.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  useLiveRefresh(["founder-announcements"], load);

  const applyDurationPreset = (days: number) => {
    const start = new Date();
    start.setMinutes(0, 0, 0);
    const end = new Date(start.getTime() + days * 24 * 60 * 60 * 1000);
    end.setHours(23, 59, 0, 0);
    setStartsAt(toLocalDatetimeInput(start));
    setEndsAt(toLocalDatetimeInput(end));
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      const res = await fetch("/api/founder-announcements/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ morningTime, eveningTime }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to save popup times.");
      toast.success("Default Morning & Evening popup times updated.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to save popup times.");
    } finally {
      setSavingConfig(false);
    }
  };

  const resetForm = () => {
    const range = defaultWeekRange();
    setEditingId(null);
    setCategory("WEEKLY_PLAN");
    setTitle("");
    setMessage("");
    setAudience("ALL_STAFF");
    setTargetUserIds([]);
    setStartsAt(range.startsAt);
    setEndsAt(range.endsAt);
    setShowMorningPopup(true);
    setShowEveningPopup(true);
    setCustomMorningTime("");
    setCustomEveningTime("");
    setRequireAckBeforeCheckIn(true);
    setIsPinned(false);
  };

  const startEdit = (item: AnnouncementItem) => {
    setEditingId(item.id);
    setCategory(item.category);
    setTitle(item.title);
    setMessage(item.message);
    setAudience(item.audience);
    setTargetUserIds(item.targets.map((t) => t.id));
    setStartsAt(toLocalDatetimeInput(new Date(item.startsAt)));
    setEndsAt(toLocalDatetimeInput(new Date(item.endsAt)));
    setShowMorningPopup(item.showMorningPopup);
    setShowEveningPopup(item.showEveningPopup);
    setCustomMorningTime(item.morningTime || "");
    setCustomEveningTime(item.eveningTime || "");
    setRequireAckBeforeCheckIn(item.requireAckBeforeCheckIn);
    setIsPinned(item.isPinned);
    setShowCreateForm(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (audience === "SELECTED_STAFF" && targetUserIds.length === 0) {
      toast.error("Please select at least one staff member.");
      return;
    }
    setSaving(true);
    try {
      const url = editingId
        ? `/api/founder-announcements/${encodeURIComponent(editingId)}`
        : "/api/founder-announcements";
      const method = editingId ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          title,
          message,
          audience,
          targetUserIds: audience === "SELECTED_STAFF" ? targetUserIds : [],
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(endsAt).toISOString(),
          showMorningPopup,
          showEveningPopup,
          morningTime: customMorningTime.trim() || null,
          eveningTime: customEveningTime.trim() || null,
          requireAckBeforeCheckIn,
          isPinned,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Unable to save announcement.");
      toast.success(editingId ? "Announcement updated!" : "Announcement published to staff!");
      resetForm();
      setShowCreateForm(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to save announcement.");
    } finally {
      setSaving(false);
    }
  };

  const handleTogglePin = async (item: AnnouncementItem) => {
    try {
      const res = await fetch(`/api/founder-announcements/${encodeURIComponent(item.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPinned: !item.isPinned }),
      });
      if (!res.ok) throw new Error("Failed to update pin status.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to update announcement.");
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm("Delete this announcement?")) return;
    try {
      const res = await fetch(`/api/founder-announcements/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed to delete announcement.");
      toast.success("Announcement deleted.");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to delete announcement.");
    }
  };

  const handleAcknowledge = async (item: AnnouncementItem) => {
    try {
      const res = await fetch(`/api/founder-announcements/${encodeURIComponent(item.id)}/ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotKey: item.activeSlot?.slotKey }),
      });
      if (!res.ok) throw new Error("Failed to acknowledge.");
      toast.success("Acknowledged!");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Unable to acknowledge.");
    }
  };

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return staffMembers;
    return staffMembers.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        (m.departmentName || "").toLowerCase().includes(q),
    );
  }, [staffMembers, staffSearch]);

  const filteredAnnouncements = useMemo(() => {
    if (activeCategory === "ALL") return announcements;
    return announcements.filter((a) => a.category === activeCategory);
  }, [announcements, activeCategory]);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Megaphone className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Founder Announcements</h1>
            <p className="text-xs text-muted-foreground">
              Weekly Plans, Monthly Plans, Yearly Plans &amp; Goals with scheduled Morning/Evening staff pop-ups
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-secondary"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => {
                if (showCreateForm) {
                  setShowCreateForm(false);
                  resetForm();
                } else {
                  resetForm();
                  setShowCreateForm(true);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm hover:opacity-95"
            >
              <Plus className="h-4 w-4" />
              {showCreateForm ? "Close Form" : "New Announcement"}
            </button>
          )}
        </div>
      </div>

      {/* Founder Default Time Settings */}
      {canManage && (
        <form
          onSubmit={handleSaveConfig}
          className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-border bg-card p-4 shadow-sm"
        >
          <div className="flex items-center gap-2.5">
            <Settings2 className="h-5 w-5 text-primary" />
            <div>
              <p className="text-sm font-semibold">Default Daily Pop-up Times (IST)</p>
              <p className="text-xs text-muted-foreground">
                Staff logging in at or after these times see active announcements before Check-In.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                Morning Time
              </label>
              <input
                type="time"
                value={morningTime}
                onChange={(e) => setMorningTime(e.target.value)}
                className="rounded-xl border border-border bg-background px-3 py-1.5 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                Evening Time
              </label>
              <input
                type="time"
                value={eveningTime}
                onChange={(e) => setEveningTime(e.target.value)}
                className="rounded-xl border border-border bg-background px-3 py-1.5 text-sm"
                required
              />
            </div>
            <button
              type="submit"
              disabled={savingConfig}
              className="rounded-xl border border-primary/30 bg-primary/10 px-4 py-2 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-50"
            >
              {savingConfig ? "Saving..." : "Save Default Times"}
            </button>
          </div>
        </form>
      )}

      {/* Create Form */}
      {canManage && showCreateForm && (
        <form
          onSubmit={handleCreate}
          className="space-y-5 rounded-2xl border border-primary/25 bg-card p-5 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            <h2 className="text-base font-semibold">
              {editingId ? "Edit Announcement" : "Publish New Plan or Goal"}
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FounderAnnouncementCategoryValue)}
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
              >
                {FOUNDER_ANNOUNCEMENT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Title</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Week 1 Sales Target & Focus"
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Details / Message</label>
            <textarea
              required
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write the weekly/monthly/yearly plan or goal details for your team..."
              className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
            />
          </div>

          {/* Visibility Window */}
          <div className="space-y-3 rounded-xl border border-border bg-background/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold">
                <Calendar className="h-3.5 w-3.5 text-primary" />
                Visibility Duration (Start &amp; End Time)
              </span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => applyDurationPreset(7)}
                  className="rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-secondary"
                >
                  This Week (7d)
                </button>
                <button
                  type="button"
                  onClick={() => applyDurationPreset(30)}
                  className="rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-secondary"
                >
                  This Month (30d)
                </button>
                <button
                  type="button"
                  onClick={() => applyDurationPreset(365)}
                  className="rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-secondary"
                >
                  This Year (365d)
                </button>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Starting Date &amp; Time
                </label>
                <input
                  type="datetime-local"
                  required
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-muted-foreground">
                  Ending Date &amp; Time
                </label>
                <input
                  type="datetime-local"
                  required
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="w-full rounded-xl border border-border bg-card px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Pop-up Schedule */}
          <div className="space-y-3 rounded-xl border border-border bg-background/50 p-4">
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              <Clock className="h-3.5 w-3.5 text-primary" />
              Login / Check-In Pop-up Schedule
            </span>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={showMorningPopup}
                    onChange={(e) => setShowMorningPopup(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  Morning Pop-up (Default {formatHHmm12h(morningTime)})
                </label>
                {showMorningPopup && (
                  <input
                    type="time"
                    value={customMorningTime}
                    onChange={(e) => setCustomMorningTime(e.target.value)}
                    title="Optional custom morning time"
                    className="rounded-lg border border-border bg-background px-2 py-1 text-xs"
                  />
                )}
              </div>
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={showEveningPopup}
                    onChange={(e) => setShowEveningPopup(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  Evening Pop-up (Default {formatHHmm12h(eveningTime)})
                </label>
                {showEveningPopup && (
                  <input
                    type="time"
                    value={customEveningTime}
                    onChange={(e) => setCustomEveningTime(e.target.value)}
                    title="Optional custom evening time"
                    className="rounded-lg border border-border bg-background px-2 py-1 text-xs"
                  />
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-5 pt-1">
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={requireAckBeforeCheckIn}
                  onChange={(e) => setRequireAckBeforeCheckIn(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                Require &ldquo;Acknowledge&rdquo; before Check-In
              </label>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="checkbox"
                  checked={isPinned}
                  onChange={(e) => setIsPinned(e.target.checked)}
                  className="h-4 w-4 rounded"
                />
                Pin to top
              </label>
            </div>
          </div>

          {/* Audience */}
          <div className="space-y-3 rounded-xl border border-border bg-background/50 p-4">
            <span className="flex items-center gap-1.5 text-xs font-semibold">
              <Users className="h-3.5 w-3.5 text-primary" />
              Target Staff
            </span>
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="radio"
                  name="audience"
                  checked={audience === "ALL_STAFF"}
                  onChange={() => setAudience("ALL_STAFF")}
                />
                All Staff in Organization
              </label>
              <label className="flex items-center gap-2 text-xs font-medium">
                <input
                  type="radio"
                  name="audience"
                  checked={audience === "SELECTED_STAFF"}
                  onChange={() => setAudience("SELECTED_STAFF")}
                />
                Selected Staff Only ({targetUserIds.length} selected)
              </label>
            </div>

            {audience === "SELECTED_STAFF" && (
              <div className="space-y-2 pt-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={staffSearch}
                    onChange={(e) => setStaffSearch(e.target.value)}
                    placeholder="Search staff by name, email, or department..."
                    className="min-w-[240px] flex-1 rounded-xl border border-border bg-card px-3 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setTargetUserIds(staffMembers.map((m) => m.id))}
                    className="rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-secondary"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetUserIds([])}
                    className="rounded-lg border border-border bg-card px-2.5 py-1 text-[11px] font-medium hover:bg-secondary"
                  >
                    Clear
                  </button>
                </div>
                <div className="grid max-h-48 gap-2 overflow-y-auto rounded-xl border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredStaff.map((member) => {
                    const checked = targetUserIds.includes(member.id);
                    return (
                      <label
                        key={member.id}
                        className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs transition ${
                          checked ? "border-primary/40 bg-primary/5" : "border-border/60 hover:bg-secondary/50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setTargetUserIds((prev) =>
                              checked ? prev.filter((id) => id !== member.id) : [...prev, member.id],
                            )
                          }
                          className="mt-0.5 h-3.5 w-3.5 rounded"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{member.name}</span>
                          <span className="block truncate text-[10px] text-muted-foreground">
                            {member.departmentName || member.roleTitle || member.role}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(false);
                resetForm();
              }}
              className="rounded-xl border border-border px-4 py-2 text-xs font-medium hover:bg-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
            >
              {saving ? (editingId ? "Saving..." : "Publishing...") : editingId ? "Save Changes" : "Publish Announcement"}
            </button>
          </div>
        </form>
      )}

      {/* Category Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveCategory("ALL")}
          className={`rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
            activeCategory === "ALL"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card hover:bg-secondary"
          }`}
        >
          All ({announcements.length})
        </button>
        {FOUNDER_ANNOUNCEMENT_CATEGORIES.map((cat) => {
          const count = announcements.filter((a) => a.category === cat.value).length;
          return (
            <button
              key={cat.value}
              type="button"
              onClick={() => setActiveCategory(cat.value)}
              className={`rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                activeCategory === cat.value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card hover:bg-secondary"
              }`}
            >
              {cat.label} ({count})
            </button>
          );
        })}
      </div>

      {/* Announcements List */}
      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Loading announcements...
        </div>
      ) : filteredAnnouncements.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center">
          <Megaphone className="mx-auto mb-2 h-8 w-8 text-muted-foreground/60" />
          <p className="text-sm font-medium">No announcements found</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {canManage
              ? "Click “New Announcement” to publish a Weekly Plan, Monthly Plan, Yearly Plan, or Goal."
              : "Active plans and goals from the Founder will appear here."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredAnnouncements.map((item) => {
            const catMeta = FOUNDER_ANNOUNCEMENT_CATEGORIES.find((c) => c.value === item.category);
            const effectiveMorning = item.morningTime || morningTime;
            const effectiveEvening = item.eveningTime || eveningTime;

            return (
              <article
                key={item.id}
                className="rounded-2xl border border-border bg-card p-5 shadow-sm transition hover:border-primary/30"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {catMeta && (
                        <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${catMeta.badgeClass}`}>
                          {catMeta.label}
                        </span>
                      )}
                      {item.isPinned && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                          <Pin className="h-3 w-3" /> Pinned
                        </span>
                      )}
                      {canManage && (
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            item.status === "ACTIVE"
                              ? "bg-emerald-500/10 text-emerald-700"
                              : item.status === "SCHEDULED"
                                ? "bg-sky-500/10 text-sky-700"
                                : "bg-slate-500/10 text-slate-600"
                          }`}
                        >
                          {item.status}
                        </span>
                      )}
                      <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {item.audience === "ALL_STAFF"
                          ? "All Staff"
                          : `${item.targets.length} Selected Staff`}
                      </span>
                    </div>
                    <h3 className="text-base font-bold">{item.title}</h3>
                  </div>

                  <div className="flex items-center gap-2">
                    {!canManage && (
                      <button
                        type="button"
                        onClick={() => void handleAcknowledge(item)}
                        disabled={item.isAcknowledgedAny && !item.activeSlot}
                        className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold ${
                          item.isAcknowledgedForSlot || item.isAcknowledgedAny
                            ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                            : "bg-primary text-primary-foreground hover:opacity-95"
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {item.isAcknowledgedForSlot || item.isAcknowledgedAny ? "Acknowledged" : "Acknowledge"}
                      </button>
                    )}
                    {canManage && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(item)}
                          className="rounded-xl border border-border p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"
                          title="Edit announcement"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(item)}
                          className="rounded-xl border border-border p-2 text-muted-foreground hover:bg-secondary hover:text-foreground"
                          title={item.isPinned ? "Unpin" : "Pin to top"}
                        >
                          <Pin className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          className="rounded-xl border border-border p-2 text-red-600 hover:bg-red-50"
                          title="Delete announcement"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                  {item.message}
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                  <div className="flex flex-wrap items-center gap-4">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatDateRange(item.startsAt, item.endsAt)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      Pop-ups:
                      {item.showMorningPopup ? ` Morning (${formatHHmm12h(effectiveMorning)})` : ""}
                      {item.showMorningPopup && item.showEveningPopup ? " ·" : ""}
                      {item.showEveningPopup ? ` Evening (${formatHHmm12h(effectiveEvening)})` : ""}
                      {!item.showMorningPopup && !item.showEveningPopup ? " Off" : ""}
                    </span>
                  </div>

                  {canManage && (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedAckId((prev) => (prev === item.id ? null : item.id))
                      }
                      className="inline-flex items-center gap-1.5 font-semibold text-primary hover:underline"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Acknowledged: {item.acknowledgedCount} / {item.recipientCount} Staff
                    </button>
                  )}
                </div>

                {canManage && expandedAckId === item.id && (
                  <div className="mt-3 rounded-xl border border-border bg-background/60 p-3 text-xs">
                    <p className="mb-2 font-semibold">Acknowledged By:</p>
                    {item.acknowledgedUsers.length === 0 ? (
                      <p className="text-muted-foreground">No staff have acknowledged this yet.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {item.acknowledgedUsers.map((u) => (
                          <span
                            key={u.id}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] text-emerald-700"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            {u.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
