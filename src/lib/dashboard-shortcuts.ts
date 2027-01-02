export type DashboardShortcutSection =
  | "My Workspace"
  | "Sales Management"
  | "Activities"
  | "Finance"
  | "Control Center";

export interface DashboardShortcutItem {
  href: string;
  label: string;
  buttonLabel: string;
  section: DashboardShortcutSection;
}

export const DASHBOARD_SHORTCUT_PAGES: readonly DashboardShortcutItem[] = [
  // My Workspace (11)
  { href: "/attendance", label: "Attendance", buttonLabel: "Attendance", section: "My Workspace" },
  { href: "/tasks", label: "Staff Tasks", buttonLabel: "Staff Tasks", section: "My Workspace" },
  { href: "/regular-tasks", label: "Regular Tasks", buttonLabel: "Regular Tasks", section: "My Workspace" },
  { href: "/daily-logs", label: "Daily Logs", buttonLabel: "Daily Logs", section: "My Workspace" },
  { href: "/group-chat", label: "OITS Chat", buttonLabel: "OITS Chat", section: "My Workspace" },
  { href: "/whatsapp", label: "WhatsApp Inbox", buttonLabel: "WhatsApp Inbox", section: "My Workspace" },
  { href: "/notes", label: "My Notes", buttonLabel: "My Notes", section: "My Workspace" },
  { href: "/daily-diary", label: "Daily Diary", buttonLabel: "Daily Diary", section: "My Workspace" },
  { href: "/handoffs", label: "Delivery Handoffs", buttonLabel: "Delivery Handoffs", section: "My Workspace" },
  { href: "/production", label: "Production", buttonLabel: "Production", section: "My Workspace" },
  { href: "/profile", label: "My Profile", buttonLabel: "My Profile", section: "My Workspace" },

  // Sales Management (5)
  { href: "/data", label: "Data", buttonLabel: "Data", section: "Sales Management" },
  { href: "/companies", label: "Campaign", buttonLabel: "Campaign", section: "Sales Management" },
  { href: "/leads", label: "Leads", buttonLabel: "Manage Leads", section: "Sales Management" },
  { href: "/enquiries", label: "Enquiry Pipeline", buttonLabel: "Open Pipeline", section: "Sales Management" },
  { href: "/clients", label: "Clients", buttonLabel: "Clients", section: "Sales Management" },

  // Activities (4)
  { href: "/follow-ups", label: "Follow-ups", buttonLabel: "Follow-ups", section: "Activities" },
  { href: "/campaigns", label: "Campaigns", buttonLabel: "Campaigns", section: "Activities" },
  { href: "/reminders", label: "Reminders", buttonLabel: "Reminders", section: "Activities" },
  { href: "/today-calendar", label: "Calendar", buttonLabel: "Today Calendar", section: "Activities" },

  // Finance (8)
  { href: "/finance", label: "Finance Dashboard", buttonLabel: "Finance", section: "Finance" },
  { href: "/finance/staff", label: "Staff Expenses", buttonLabel: "Staff Expenses", section: "Finance" },
  { href: "/finance/transactions", label: "Transactions", buttonLabel: "Transactions", section: "Finance" },
  { href: "/finance/categories", label: "Categories", buttonLabel: "Categories", section: "Finance" },
  { href: "/finance/events", label: "Events", buttonLabel: "Events", section: "Finance" },
  { href: "/finance/goals", label: "Goals", buttonLabel: "Goals", section: "Finance" },
  { href: "/finance/subscriptions", label: "Subscriptions", buttonLabel: "Subscriptions", section: "Finance" },
  { href: "/finance/analytics", label: "Analytics", buttonLabel: "Analytics", section: "Finance" },

  // Control Center (10)
  { href: "/office-log", label: "Office Log", buttonLabel: "Office Log", section: "Control Center" },
  { href: "/staff-profile", label: "Staff Profile", buttonLabel: "Staff Profile", section: "Control Center" },
  { href: "/oculix", label: "Oculix AI", buttonLabel: "Oculix AI", section: "Control Center" },
  { href: "/reports", label: "Reports", buttonLabel: "Reports", section: "Control Center" },
  { href: "/team", label: "Team & Roles", buttonLabel: "Add Team", section: "Control Center" },
  { href: "/services", label: "Categories & Services", buttonLabel: "Services", section: "Control Center" },
  { href: "/integrations", label: "Integrations", buttonLabel: "Integrations", section: "Control Center" },
  { href: "/subscription", label: "Subscription", buttonLabel: "Subscription", section: "Control Center" },
  { href: "/settings", label: "Settings", buttonLabel: "Settings", section: "Control Center" },
  { href: "/help-center", label: "Help Center", buttonLabel: "Help Center", section: "Control Center" },
] as const;

export const DEFAULT_DASHBOARD_SHORTCUTS: readonly string[] = [
  "/attendance",
  "/today-calendar",
  "/team",
  "/leads",
  "/enquiries",
];

const SHORTCUT_MAP = new Map<string, DashboardShortcutItem>(
  DASHBOARD_SHORTCUT_PAGES.map((item) => [item.href, item]),
);

export function dashboardShortcutsStorageKey(userId: string) {
  return `oits-crm-dashboard-shortcuts:${userId}`;
}

export function normalizeShortcutPath(pathname: string): string {
  if (!pathname) return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

export function findDashboardShortcutByPath(pathname: string): DashboardShortcutItem | null {
  return SHORTCUT_MAP.get(normalizeShortcutPath(pathname)) ?? null;
}

export function parseDashboardShortcuts(raw: string | null): string[] {
  if (raw === null) return [...DEFAULT_DASHBOARD_SHORTCUTS];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_DASHBOARD_SHORTCUTS];
    const seen = new Set<string>();
    const valid: string[] = [];
    for (const item of parsed) {
      if (typeof item === "string" && SHORTCUT_MAP.has(item) && !seen.has(item)) {
        seen.add(item);
        valid.push(item);
      }
    }
    return valid;
  } catch {
    return [...DEFAULT_DASHBOARD_SHORTCUTS];
  }
}

export function toggleDashboardShortcut(
  current: readonly string[],
  href: string,
  enabled?: boolean,
): string[] {
  if (!SHORTCUT_MAP.has(href)) return [...current];
  const exists = current.includes(href);
  const shouldEnable = enabled ?? !exists;
  if (shouldEnable) {
    return exists ? [...current] : [...current, href];
  }
  return current.filter((item) => item !== href);
}
