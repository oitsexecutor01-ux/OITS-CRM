export type FounderAnnouncementCategoryValue =
  | "WEEKLY_PLAN"
  | "MONTHLY_PLAN"
  | "YEARLY_PLAN"
  | "GOALS";

export type FounderAnnouncementAudienceValue = "ALL_STAFF" | "SELECTED_STAFF";

export const FOUNDER_ANNOUNCEMENT_CATEGORIES: ReadonlyArray<{
  value: FounderAnnouncementCategoryValue;
  label: string;
  shortLabel: string;
  badgeClass: string;
}> = [
  {
    value: "WEEKLY_PLAN",
    label: "Weekly Plan",
    shortLabel: "Weekly",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  {
    value: "MONTHLY_PLAN",
    label: "Monthly Plan",
    shortLabel: "Monthly",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  {
    value: "YEARLY_PLAN",
    label: "Yearly Plan",
    shortLabel: "Yearly",
    badgeClass: "bg-amber-50 text-amber-700 border-amber-200",
  },
  {
    value: "GOALS",
    label: "Goals",
    shortLabel: "Goals",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
];

export const CATEGORY_LABEL_MAP: Record<FounderAnnouncementCategoryValue, string> = {
  WEEKLY_PLAN: "Weekly Plan",
  MONTHLY_PLAN: "Monthly Plan",
  YEARLY_PLAN: "Yearly Plan",
  GOALS: "Goals",
};

export function canManageFounderAnnouncements(user: {
  isOwner?: boolean;
  role?: string | null;
  orgRole?: string | null;
} | null | undefined): boolean {
  if (!user) return false;
  return !!user.isOwner || user.orgRole === "FOUNDER" || user.role === "FOUNDER_ADMIN";
}

export function isValidHHmm(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function parseHHmmToMinutes(value: string | null | undefined, fallback: string): number {
  const target = value && isValidHHmm(value) ? value : fallback;
  const [h, m] = target.split(":").map(Number);
  return h * 60 + m;
}

export function formatHHmm12h(value: string): string {
  if (!isValidHHmm(value)) return value;
  const [h, m] = value.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 || 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

export function getIstClock(now = new Date()): { dateKey: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const dateKey = `${pick("year")}-${pick("month")}-${pick("day")}`;
  const minutes = Number(pick("hour")) * 60 + Number(pick("minute"));
  return { dateKey, minutes };
}

export function resolveActivePopupSlot(
  announcement: {
    startsAt: Date | string;
    endsAt: Date | string;
    showMorningPopup: boolean;
    showEveningPopup: boolean;
    morningTime?: string | null;
    eveningTime?: string | null;
  },
  config: { morningTime: string; eveningTime: string },
  now = new Date(),
): { slotKey: string; slotLabel: "MORNING" | "EVENING"; triggerTime: string } | null {
  const start = new Date(announcement.startsAt);
  const end = new Date(announcement.endsAt);
  if (now < start || now > end) return null;

  const { dateKey, minutes } = getIstClock(now);
  const morningStr = announcement.morningTime && isValidHHmm(announcement.morningTime)
    ? announcement.morningTime
    : config.morningTime;
  const eveningStr = announcement.eveningTime && isValidHHmm(announcement.eveningTime)
    ? announcement.eveningTime
    : config.eveningTime;

  const morningMin = parseHHmmToMinutes(morningStr, "09:00");
  const eveningMin = parseHHmmToMinutes(eveningStr, "16:00");

  if (announcement.showEveningPopup && minutes >= eveningMin) {
    return {
      slotKey: `${dateKey}:EVENING`,
      slotLabel: "EVENING",
      triggerTime: eveningStr,
    };
  }

  if (announcement.showMorningPopup && minutes >= morningMin) {
    return {
      slotKey: `${dateKey}:MORNING`,
      slotLabel: "MORNING",
      triggerTime: morningStr,
    };
  }

  return null;
}
