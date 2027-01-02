"use client";

import { RealtimeProvider, useLiveRefresh } from "@/components/RealtimeProvider";
import { ChatCallProvider } from "./ChatCalls";
import { AlertSoundProvider } from "@/components/AlertSoundProvider";
import { LiveNotifications } from "@/components/LiveNotifications";
import { AiAssistant } from "@/components/AiAssistant";
import { CelebrationLayer } from "@/components/CelebrationLayer";
import { detachDevicePush, SyncDevicePush } from "@/components/PushNotifications";

import { hasUserPermission } from "@/lib/rbac";

import { DataStatusProvider } from "@/components/RecordDataStatus";
import { canManageServiceCatalog } from "@/lib/service-catalog";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { ParallaxBackground } from "@/components/ParallaxBackground";
import { SpotlightContainers } from "@/components/SpotlightContainers";
import { CrmMark } from "@/components/CrmMark";
import { useTheme } from "@/components/ThemeProvider";
import { LogoLoader } from "@/components/LogoLoader";
import { useState, createContext, useContext, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  CalendarDays,
  ChevronDown,
  Receipt,
  ChevronLeft,
  ChevronRight,
  StickyNote,
  MessagesSquare,
  Megaphone,
  MapPinned,
  LayoutDashboard,
  Building2,
  Users,
  Sparkles,
  Kanban,
  BriefcaseBusiness,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  CheckSquare,
  BellRing,
  FileSpreadsheet,
  FileText,
  BarChart3,
  ClipboardCheck,
  ClipboardList,
  Bot,
  PlugZap,
  UserRound,
  Settings,
  LifeBuoy,
  Sun,
  Moon,
  CreditCard,
  Factory,
  Wallet,
  ArrowLeftRight,
  Tags,
  Target,
  Repeat,
  PieChart,
  Share2,
  Boxes,
} from "lucide-react";
import type { Department, OrgRole, UserRole } from "@prisma/client";
import { isLeadership, ORG_LABELS } from "@/lib/organization";
import { canReadTeamAttendance } from "@/lib/attendance";
import { isModuleAllowed } from "@/lib/module-control";
import { isSidebarRouteHidden } from "@/lib/sidebar-features";
import { ROLE_LABELS } from "@/lib/rbac";
import { cn } from "@/lib/utils";
import {
  SidebarQuickActionLink,
  MainQuickFlowPipeline,
} from "@/components/SidebarQuickFlow";

import { SubscriptionNotices } from "./SubscriptionNotices";
import { DashboardShortcutsProvider, AddToDashboardCheckbox } from "@/components/DashboardShortcuts";
import { FounderAnnouncementPopup } from "@/components/FounderAnnouncementsOverlay";
import { toast } from "react-toastify";
import { CompanyWorkspace } from "@/components/CompanyWorkspace";

export interface AuthUser {
  organizationId?: string; roleTitle?: string | null; departmentName?: string | null; isOwner?: boolean; manageTeam?: boolean; permissions?: string[]; hiddenSidebarItems?: string[];
  id: string;
  name: string;
  email: string;
  role: UserRole;
  orgRole?: OrgRole | null;
  department?: Department | null;
  reportsToId?: string | null;
  organization?: {
    id: string;
    name: string;
    subscriptionPlan?: string;
    businessCategory: string;
    customBusinessCategory: string;
    enabledFeatures?: string[];
    disabledModules?: string[];
    featuresConfigured?: boolean;
    onboardingCompleted: boolean;
  } | null;
}

const AuthContext = createContext<{
  user: AuthUser | null;
  loading: boolean;
  refreshUser: () => Promise<void>;
}>({
  user: null,
  loading: true,
  refreshUser: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/daily-logs", label: "Daily Logs", icon: FileText },
  { href: "/attendance", label: "Attendance", icon: ClipboardCheck },
  { href: "/tasks", label: "Staff Tasks", icon: CheckSquare },
  { href: "/regular-tasks", label: "Regular Tasks", icon: Repeat },
  { href: "/follow-ups", label: "Follow-ups", icon: CheckSquare },
  { href: "/leads", label: "Leads", icon: Sparkles },
  { href: "/enquiries", label: "Enquiry Pipeline", icon: Kanban },
  { href: "/companies", label: "Campaign", icon: Building2 },
  { href: "/contacts", label: "Contacts", icon: Users },
  { href: "/clients", label: "Clients", icon: BriefcaseBusiness },
  { href: "/bulk-import", label: "Bulk Data Import", icon: FileSpreadsheet },
  { href: "/group-chat", label: "OITS Chat", icon: MessagesSquare },
  { href: "/whatsapp", label: "WhatsApp Inbox", icon: MessagesSquare },
  { href: "/reminders", label: "Reminders", icon: BellRing },
  { href: "/data", label: "Data", icon: FileText },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/social-media", label: "Social Media Management", icon: Share2 },
  { href: "/announcements", label: "Announcements", icon: Megaphone },
  { href: "/import", label: "Excel Import", icon: FileSpreadsheet },
  { href: "/reports", label: "Reports", icon: BarChart3 },
  { href: "/notes", label: "My Notes", icon: StickyNote },
  { href: "/daily-diary", label: "Daily Diary", icon: BookOpen },
  { href: "/help-center", label: "Help Center", icon: LifeBuoy },
  { href: "/handoffs", label: "Delivery Handoffs", icon: ClipboardCheck },
  { href: "/production", label: "Production", icon: Factory },
  { href: "/stock-management", label: "Stock Management", icon: Boxes },
  { href: "/finance", label: "Finance Dashboard", icon: Wallet },
  { href: "/finance/staff", label: "Staff Expenses", icon: Users },
  { href: "/finance/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/finance/categories", label: "Categories", icon: Tags },
  { href: "/finance/events", label: "Events", icon: Sparkles },
  { href: "/finance/goals", label: "Goals", icon: Target },
  { href: "/finance/subscriptions", label: "Subscriptions", icon: Repeat },
  { href: "/finance/analytics", label: "Analytics", icon: PieChart },
  { href: "/integrations", label: "Integrations", icon: PlugZap },
];

const SIDEBAR_GROUPS = [
  { title: "My Workspace", icon: UserRound, routes: [
    "/announcements", "/attendance", "/tasks", "/regular-tasks", "/daily-logs", "/group-chat", "/whatsapp", "/notes", "/daily-diary", "/handoffs", "/production", "/stock-management",
  ] },
  { title: "Sales Management", icon: BriefcaseBusiness, routes: [
    "/data", "/companies", "/leads", "/enquiries", "/clients",
  ] },
  { title: "Activities", icon: CalendarDays, routes: [
    "/follow-ups", "/campaigns", "/social-media", "/reminders", "/today-calendar",
  ] },
  { title: "Finance", icon: Wallet, routes: [
    "/finance", "/finance/staff", "/finance/transactions", "/finance/categories", "/finance/events", "/finance/goals", "/finance/subscriptions", "/finance/analytics",
  ] },
  { title: "Control Center", icon: Settings, routes: [
    "/office-log", "/staff-profile", "/billing", "/oculix", "/reports", "/team", "/services", "/integrations", "/subscription", "/settings", "/help-center",
  ] },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { theme, setTheme, setPreferenceUser } = useTheme();
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarHovered, setSidebarHovered] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(false);
  const sidebarExpanded = sidebarPinned || sidebarHovered;
  const [manualOpenGroup, setManualOpenGroup] = useState<{ pathname: string; title: string | null } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [productionAccess, setProductionAccess] = useState(false);
  const [socialMediaAccess, setSocialMediaAccess] = useState(false);
  const [stockManagementAccess, setStockManagementAccess] = useState(false);
  const [productionRefresh, setProductionRefresh] = useState(0);
  const [adminPageAccess, setAdminPageAccess] = useState<{ officeLog: boolean; staffProfile: boolean; billing: boolean }>({
    officeLog: false,
    staffProfile: false,
    billing: false,
  });

  useEffect(() => {
    if (!user?.id) return;
    const controller = new AbortController();
    void fetch("/api/production/status", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!controller.signal.aborted) {
          setProductionAccess(data?.canAccess === true);
          setSocialMediaAccess(data?.socialMediaCanAccess === true);
          setStockManagementAccess(data?.stockManagementCanAccess === true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setProductionAccess(false);
          setSocialMediaAccess(false);
          setStockManagementAccess(false);
        }
      });
    void fetch("/api/admin-page-access", { cache: "no-store", signal: controller.signal })
      .then(response => response.ok ? response.json() : null)
      .then(data => {
        if (!controller.signal.aborted) {
          setAdminPageAccess({
            officeLog: data?.access?.officeLog === true,
            staffProfile: data?.access?.staffProfile === true,
            billing: data?.access?.billing === true,
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setAdminPageAccess({ officeLog: false, staffProfile: false, billing: false });
      });
    return () => controller.abort();
  }, [user?.id, productionRefresh]);

  useEffect(() => {
    setPreferenceUser(user?.id ?? null);
    return () => setPreferenceUser(null);
  }, [user?.id, setPreferenceUser]);

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.user) {
        throw new Error(data?.error || "Unable to load your account. Please try again shortly.");
      }
      setUser(current => JSON.stringify(current) === JSON.stringify(data.user) ? current : data.user);
      setProductionRefresh(value => value + 1);
      setAuthError(null);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : "Unable to load your account.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) return refreshUser(); });
    return () => { active = false; };
  }, [refreshUser]);

  useEffect(() => {
    if (user?.organization && !user.organization.onboardingCompleted && user.isOwner && pathname !== "/onboarding") {
      router.replace("/onboarding");
    }
  }, [user, pathname, router]);

  useEffect(() => {
    const refresh = () => { void refreshUser(); };
    const refreshPageAccess = () => setProductionRefresh(value => value + 1);
    window.addEventListener("oits:workspace-updated", refresh);
    window.addEventListener("oits:admin-page-access-updated", refreshPageAccess);
    return () => {
      window.removeEventListener("oits:workspace-updated", refresh);
      window.removeEventListener("oits:admin-page-access-updated", refreshPageAccess);
    };
  }, [refreshUser]);
  useLiveRefresh(["team"], () => refreshUser());

  const handleLogout = async () => {
    try { await detachDevicePush(); } catch {
      toast.error("Unable to disconnect device notifications. Please check your connection and try signing out again.");
      return;
    }
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  const navItems = [
    ...NAV_ITEMS,
    ...(user && (isLeadership(user) || adminPageAccess.officeLog)
      ? [{ href: "/office-log", label: "Office Log", icon: ClipboardList }]
      : []),
    ...(user && (isLeadership(user) || adminPageAccess.staffProfile)
      ? [{ href: "/staff-profile", label: "Staff Profile", icon: UserRound }]
      : []),
    ...(user && (isLeadership(user) || adminPageAccess.billing)
      ? [{ href: "/billing", label: "Billing", icon: Receipt }]
      : []),
    ...(canManageServiceCatalog(user) ? [{ href: "/services", label: "Categories & Services", icon: FileText }] : []),
    { href: "/team", label: "Team & Roles", icon: ShieldCheck },
    ...(user && isLeadership(user)
      ? [{ href: "/subscription", label: "Subscription", icon: CreditCard }]
      : []),
    ...(user && hasUserPermission(user, "clients:read") ? [{ href: "/client-map", label: "Client Map", icon: MapPinned }] : []),
    ...(user && hasUserPermission(user, "oculix:review")
      ? [
          { href: "/oculix", label: "Oculix AI", icon: Bot },
        ]
      : []),
    { href: "/settings", label: "Settings", icon: Settings },
  ];

  // Dashboard, Attendance, Staff Tasks, Daily Logs, OITS Chat and Calendar are common for all team members.
  // Optional features below appear only when the member has the matching permission.
  const navPermissions: Partial<Record<string, import("@/lib/rbac").Permission>> = {
    "/follow-ups": "followups:read",
    "/leads": "leads:read",
    "/enquiries": "enquiries:read",
    "/companies": "companies:read",
    "/contacts": "contacts:read",
    "/clients": "clients:read",
    "/bulk-import": "imports:read",
    "/whatsapp": "integrations:read",
    "/reminders": "reminders:read",
    "/data": "leads:read",
    "/campaigns": "leads:read",
    "/import": "imports:read",
    "/reports": "reports:read",
    "/notes": "notes:read",
    "/daily-diary": "notes:read",
    "/handoffs": "handoffs:read",
    "/integrations": "integrations:read",
    "/team": "users:read",
  };
  const companyOnlyFinanceRoutes = new Set([
    "/finance/transactions", "/finance/categories", "/finance/events", "/finance/goals", "/finance/subscriptions", "/finance/analytics",
  ]);
  const isFinanceAdminUser = !!user && (isLeadership(user) || hasUserPermission(user, "finance:manage"));
  const sidebarItems = new Map(
    navItems
      .filter(item => {
        const requiredPermission = navPermissions[item.href];
        if (user && requiredPermission && !hasUserPermission(user, requiredPermission)) return false;
        return (
          isModuleAllowed(item.href, user?.organization?.disabledModules) &&
          !isSidebarRouteHidden(item.href, user?.hiddenSidebarItems) &&
          (item.href !== "/production" || productionAccess) &&
          (item.href !== "/social-media" || socialMediaAccess) &&
          (item.href !== "/stock-management" || stockManagementAccess) &&
          (!companyOnlyFinanceRoutes.has(item.href) || isFinanceAdminUser)
        );
      })
      .map(item => [item.href, item]),
  );
  sidebarItems.set("/today-calendar", { href: "/today-calendar", label: "Calendar", icon: CalendarDays });
  const groups = SIDEBAR_GROUPS.map(group => ({
    ...group,
    items: group.routes.flatMap(route => {
      const item = sidebarItems.get(route);
      return item ? [item] : [];
    }),
  })).filter(group => group.items.length > 0);
  const isActive = (href: string) => pathname === href || (href !== "/" && href !== "/finance" && pathname.startsWith(href + "/"));
  const activeGroupTitle = groups.find(g => g.items.some(item => isActive(item.href)))?.title ?? null;
  const openGroup = manualOpenGroup?.pathname === pathname ? manualOpenGroup.title : activeGroupTitle;

  const renderLink = (item: typeof navItems[number], collapsed = false) => {
    const Icon = item.icon;
    const active = isActive(item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        aria-current={active ? "page" : undefined}
        title={collapsed ? item.label : undefined}
        onClick={() => setMobileOpen(false)}
        className={cn(
          "flex items-center rounded-xl py-2.5 text-sm font-medium transition",
          collapsed ? "justify-center px-0" : "gap-3 px-3.5",
          active
            ? "bg-indigo-600 text-white shadow-sm"
            : "text-slate-300 hover:bg-slate-800 hover:text-white"
        )}
      >
        <Icon className="h-4 w-4 shrink-0" />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </Link>
    );
  };

  const renderSidebarContent = (collapsed: boolean) => (
    <div className="crm-sidebar flex h-full flex-col overflow-hidden bg-slate-900 text-slate-100">
      <div
        className={cn(
          "flex shrink-0 items-center border-b border-slate-800 py-4",
          collapsed ? "justify-center px-2" : "justify-between px-5",
        )}
      >
        <Link href="/" className="flex items-center gap-2.5" title={collapsed ? "OITS CRM" : undefined}>
          <CrmMark />
          {!collapsed && (
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-white">OITS CRM</div>
              <div className="truncate text-[11px] text-slate-400">Sales & Client Ops</div>
            </div>
          )}
        </Link>
        {!collapsed && (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:hidden"
            aria-label="Close navigation"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {!collapsed && <CompanyWorkspace compact />}
      <nav className={cn("min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain", collapsed ? "p-2" : "p-3")}>
        {!collapsed && <SidebarQuickActionLink onNavigate={() => setMobileOpen(false)} />}
        {renderLink(NAV_ITEMS[0], collapsed)}
        {groups.map(({ title, icon: Icon, items }) => {
          if (!items.length) return null;
          const active = items.some(item => isActive(item.href));
          if (collapsed) {
            return (
              <div
                key={title}
                title={title}
                className={cn(
                  "flex items-center justify-center rounded-xl py-2.5 transition",
                  active ? "bg-indigo-600 text-white shadow-sm" : "text-slate-300 hover:bg-slate-800 hover:text-white",
                )}
              >
                <Icon size={18} />
              </div>
            );
          }
          const isGroupOpen = openGroup === title;
          return (
            <div key={title}>
              <button
                type="button"
                aria-expanded={isGroupOpen}
                onClick={() => setManualOpenGroup({ pathname, title: isGroupOpen ? null : title })}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-3 rounded-xl px-3.5 py-3 text-left text-sm font-semibold hover:bg-slate-800",
                  active || isGroupOpen ? "bg-slate-800 text-white" : "text-slate-300"
                )}
              >
                <Icon size={16} className="shrink-0" />
                <span className="truncate">{title}</span>
                <ChevronDown size={15} className={cn("ml-auto shrink-0 transition-transform duration-200", isGroupOpen && "rotate-180")} />
              </button>
              {isGroupOpen && (
                <div className="my-1 ml-5 space-y-1 border-l border-slate-700 pl-1">
                  {items.map(item => renderLink(item, false))}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className={cn("shrink-0 border-t border-slate-800", collapsed ? "p-2" : "p-4")}>
        {user ? (
          collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <Link
                href="/profile"
                onClick={() => setMobileOpen(false)}
                title={`${user.name} (${user.email})`}
                aria-label="Open my profile"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800/80 text-xs font-bold text-white transition hover:bg-slate-700"
              >
                {(user.name || "U").slice(0, 1).toUpperCase()}
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                title="Logout"
                aria-label="Logout"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-700 text-slate-300 transition hover:bg-slate-800 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <Link
                href="/profile"
                onClick={() => setMobileOpen(false)}
                className="block rounded-xl bg-slate-800/80 px-3 py-2.5 transition hover:bg-slate-700"
                aria-label="Open my profile"
              >
                <div className="text-[11px] font-medium text-slate-400">My Profile</div>
                <div className="truncate text-sm font-semibold text-white">{user.name}</div>
                <div className="truncate text-xs text-slate-400">{user.email}</div>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition"
              >
                <LogOut className="h-3.5 w-3.5" />
                Logout
              </button>
            </div>
          )
        ) : (
          <div className={cn("animate-pulse rounded-xl bg-slate-800", collapsed ? "h-10" : "h-20")} />
        )}
      </div>
    </div>
  );

  if (loading || (!user && !authError)) {
    return <LogoLoader fullScreen label="Loading your account…" />;
  }

  return (
    <AuthContext.Provider value={{ user, loading, refreshUser }}>
      <DashboardShortcutsProvider userId={user?.id}>
      <SubscriptionNotices canUpgrade={!!user && isLeadership(user)} />
      <RealtimeProvider key={user?.id || "anonymous"} userId={user?.id}>
      <AlertSoundProvider userId={user?.id}>
      <ChatCallProvider>
      <div className="relative isolate flex min-h-screen w-full overflow-x-clip bg-slate-50">
        <ParallaxBackground />
        {/* Desktop & Tablet Sidebar (icons only, expands on hover or open/close toggle) */}
        <div
          className={cn("relative hidden shrink-0 transition-[width] duration-200 ease-out lg:block", sidebarPinned ? "w-64" : "w-[72px]")}
          onMouseEnter={() => setSidebarHovered(true)}
          onMouseLeave={() => setSidebarHovered(false)}
        >
          <aside
            className={cn(
              "fixed inset-y-0 left-0 z-40 h-dvh transition-[width,box-shadow] duration-200 ease-out",
              sidebarExpanded ? "w-64 shadow-2xl" : "w-[72px]",
            )}
          >
            {renderSidebarContent(!sidebarExpanded)}
            <button
              type="button"
              onClick={() => {
                if (sidebarExpanded) {
                  setSidebarPinned(false);
                  setSidebarHovered(false);
                } else {
                  setSidebarPinned(true);
                }
              }}
              aria-label={sidebarExpanded ? "Close sidebar" : "Open sidebar"}
              title={sidebarExpanded ? "Close sidebar" : "Open sidebar"}
              className="absolute -right-3 top-5 z-50 flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-md transition hover:bg-slate-100"
            >
              {sidebarExpanded ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            </button>
          </aside>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/60"
              onClick={() => setMobileOpen(false)}
            />
            <aside className="relative z-10 h-full w-64 max-w-[80vw]">{renderSidebarContent(false)}</aside>
          </div>
        )}

        {/* Main Content */}
        <div className="flex min-w-0 flex-1 flex-col">
          <SyncDevicePush userId={user?.id} />
          <div className="sticky top-0 z-30">
            <header className="relative z-10 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 py-2.5 backdrop-blur-xs sm:px-4 sm:py-3 lg:justify-end lg:px-8">
              <div className="flex min-w-0 items-center gap-2 lg:hidden">
                <button
                  type="button"
                  onClick={() => setMobileOpen(true)}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-100"
                  aria-label="Open menu"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <Link href="/" className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-slate-900">
                  <CrmMark size={28} />
                  <span className="truncate">OITS CRM</span>
                </Link>
              </div>
              <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                <span className="hidden text-xs font-medium text-slate-500 sm:block">
                  {user ? (user.roleTitle || (user.orgRole ? ORG_LABELS[user.orgRole] : ROLE_LABELS[user.role])) : ""}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={theme === "dark"}
                  aria-label="Toggle dark mode"
                  title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                  onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 sm:h-10 sm:w-10"
                >
                  {theme === "dark" ? <Sun className="h-[18px] w-[18px]" aria-hidden="true" /> : <Moon className="h-[18px] w-[18px]" aria-hidden="true" />}
                </button>
                <Link
                  href="/settings"
                  aria-label="Open settings"
                  title="Settings"
                  aria-current={pathname === "/settings" ? "page" : undefined}
                  className={cn(
                    "inline-flex h-9 w-9 items-center justify-center rounded-xl border transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 sm:h-10 sm:w-10",
                    pathname === "/settings"
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                  )}
                >
                  <Settings className="h-[18px] w-[18px] sm:h-5 sm:w-5" aria-hidden="true" />
                </Link>
                <LiveNotifications />
              </div>
            </header>

            <MainQuickFlowPipeline />
          </div>

          <SpotlightContainers className="min-w-0 flex-1 p-4 pb-[calc(112px+env(safe-area-inset-bottom,0px))] sm:p-6 sm:pb-[calc(112px+env(safe-area-inset-bottom,0px))] lg:p-8 lg:pb-8">
            {authError ? (
              <div role="alert" className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
                {authError}
                <button type="button" onClick={() => { void refreshUser(); }} className="ml-3 font-semibold underline">
                  Retry
                </button>
              </div>
            ) : null}
            {isModuleAllowed(pathname, user?.organization?.disabledModules)
              ? (
                <DataStatusProvider key={user?.id || "anonymous"}>
                  <AddToDashboardCheckbox />
                  {children}
                </DataStatusProvider>
              )
              : <div className="p-8 text-center">This module is disabled for your company.</div>}
          </SpotlightContainers>

          <MobileBottomNav groups={groups} onLogout={handleLogout} />
          {user && <FounderAnnouncementPopup />}
          <CelebrationLayer />
          {user && <AiAssistant key={user.id} userId={user.id} userName={user.name} />}
        </div>
      </div>
      </ChatCallProvider>
      </AlertSoundProvider>
      </RealtimeProvider>
      </DashboardShortcutsProvider>
    </AuthContext.Provider>
  );
}
