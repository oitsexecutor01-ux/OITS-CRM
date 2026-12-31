import { lazy, Suspense, useEffect, useState, type ComponentType } from "react";
import { AppShell } from "@/components/AppShell";
import { LogoLoader } from "@/components/LogoLoader";
import { useLocation, usePathname, useParams, RouteParams, navigate } from "./next/navigation";
import { crmRoutes } from "./route-table";
import { ProductionComingSoon } from "@/components/ProductionComingSoon";
import SocialMediaManagementClientPage from "@/app/(crm)/social-media/ClientPage";
import StockManagementClientPage from "@/app/(crm)/stock-management/ClientPage";
import { SubscriptionPlans } from "@/components/SubscriptionPlans";
import { CampaignDetail } from "@/components/CampaignDetail";
import FinanceEventDetail from "@/app/(crm)/finance/events/[id]/ClientPage";
import { PlatformAdminPanel } from "@/app/platform-admin/PlatformAdminPanel";
import { AnnouncementsPanel } from "@/app/platform-admin/announcements/AnnouncementsPanel";
import { TicketsPanel } from "@/app/platform-admin/tickets/TicketsPanel";
import type { ComponentProps } from "react";
const Login = lazy(() => import("@/app/login/page"));
const Signup = lazy(() => import("@/app/signup/page"));
const Verify = lazy(() => import("@/app/verify/page"));
const Invite = lazy(() => import("@/app/accept-invite/page"));
const Onboarding = lazy(() => import("@/app/onboarding/page"));
const PlatformLogin = lazy(() => import("@/app/platform-admin/login/page"));
const NotFound = lazy(() => import("@/app/not-found"));
const publicRoutes: Record<string, ComponentType> = { "/login": Login, "/signup": Signup, "/verify": Verify, "/accept-invite": Invite, "/onboarding": Onboarding, "/platform-admin/login": PlatformLogin };

function Redirect({ to }: { to: string }) { useEffect(() => navigate(to, true), [to]); return <LogoLoader fullScreen />; }
function RemoteView<T>({ endpoint, render, onDenied }: { endpoint: string; render: (data: T) => React.ReactNode; onDenied?: string }) {
  const [state, setState] = useState<{ endpoint: string; data?: T; status?: number }>();
  useEffect(() => {
    const controller = new AbortController();
    void fetch(endpoint, { signal: controller.signal }).then(async response => {
      if (!response.ok) { if (!controller.signal.aborted) setState({ endpoint, status: response.status }); return; }
      const data = await response.json() as T;
      if (!controller.signal.aborted) setState({ endpoint, data });
    }).catch(() => { if (!controller.signal.aborted) setState({ endpoint, status: 503 }); });
    return () => controller.abort();
  }, [endpoint]);
  if (!state || state.endpoint !== endpoint) return <LogoLoader />;
  if (state.status && onDenied && [401, 403].includes(state.status)) return <Redirect to={onDenied} />;
  if (state.status) return state.status === 404 ? <NotFound /> : <div className="p-8 text-center" role="alert">Unable to load this page ({state.status}). Refresh to retry.</div>;
  return state.data ? <>{render(state.data)}</> : <LogoLoader />;
}
function Production() { return <RemoteView<{canAccess: boolean}> endpoint="/api/production/status" render={data => data.canAccess ? <ProductionComingSoon /> : <NotFound />} />; }
function SocialMedia() { return <RemoteView<{socialMediaCanAccess: boolean}> endpoint="/api/production/status" render={data => data.socialMediaCanAccess ? <SocialMediaManagementClientPage /> : <NotFound />} />; }
function StockManagement() { return <RemoteView<{stockManagementCanAccess: boolean}> endpoint="/api/production/status" render={data => data.stockManagementCanAccess ? <StockManagementClientPage /> : <NotFound />} />; }
function Subscription() { return <RemoteView<ComponentProps<typeof SubscriptionPlans>> endpoint="/api/subscription/view" onDenied="/" render={data => <SubscriptionPlans {...data} />} />; }
function Campaign() { const { id } = useParams<{id: string}>(); return <CampaignDetail key={id} id={id} />; }
function FinanceEvent() { const { id } = useParams<{id: string}>(); return <FinanceEventDetail key={id} eventId={id} />; }
function ReminderCall() { const { id } = useParams<{id: string}>(); return <RemoteView<{title: string; companyName: string; callPhone: string}> endpoint={`/api/reminders/${encodeURIComponent(id)}/call`} render={reminder => <section className="mx-auto max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6"><h1 className="text-xl font-bold text-slate-900">{reminder.title}</h1><p className="text-sm text-slate-600">{reminder.companyName}</p><a className="inline-flex rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white" href={`tel:+${reminder.callPhone}`}>Call +{reminder.callPhone}</a><a className="block text-sm text-slate-600 underline" href="/reminders">Back to Reminders</a></section>} />; }
const specialRoutes = [["/production", Production], ["/social-media", SocialMedia], ["/stock-management", StockManagement], ["/subscription", Subscription], ["/campaigns/[id]", Campaign], ["/finance/events/[id]", FinanceEvent], ["/reminders/[id]/call", ReminderCall], ["/appointments", () => <Redirect to="/follow-ups?view=ALL" />], ["/quotations", () => <Redirect to="/enquiries?stage=QUOTATION" />], ["/sheet-categories", () => <Redirect to="/bulk-import" />]] as const;

export function Routes() {
  useLocation();
  const pathname = usePathname().replace(/\/$/, "") || "/";
  const Public = publicRoutes[pathname];
  if (Public) return <Public />;
  if (pathname === "/platform-admin" || pathname === "/platform-admin/announcements" || pathname === "/platform-admin/tickets") return <RemoteView<{email: string}> endpoint="/api/platform-admin/me" onDenied="/platform-admin/login" render={({email}) => pathname.endsWith("announcements") ? <AnnouncementsPanel email={email} /> : pathname.endsWith("tickets") ? <TicketsPanel email={email} /> : <PlatformAdminPanel email={email} />} />;
  for (const [pattern, Page] of [...crmRoutes, ...specialRoutes]) {
    const match = new RegExp(`^${pattern.replace(/\[id\]/g, "([^/]+)")}$`).exec(pathname);
    if (match) {
      let id = "";
      try { id = match[1] ? decodeURIComponent(match[1]) : ""; } catch { return <NotFound />; }
      return <AppShell><RouteParams.Provider value={id ? { id } : {}}><Suspense fallback={<LogoLoader />}><Page key={pathname} /></Suspense></RouteParams.Provider></AppShell>;
    }
  }
  return <NotFound />;
}
