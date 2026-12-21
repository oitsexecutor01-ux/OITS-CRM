import { createContext, useContext, useMemo, useSyncExternalStore } from "react";

const NAVIGATE = "crm:navigate";
const listeners = (callback: () => void) => {
  window.addEventListener("popstate", callback);
  window.addEventListener(NAVIGATE, callback);
  return () => { window.removeEventListener("popstate", callback); window.removeEventListener(NAVIGATE, callback); };
};
export function useLocation() {
  return useSyncExternalStore(listeners, () => window.location.pathname + window.location.search + window.location.hash);
}
export function navigate(href: string, replace = false) {
  const url = new URL(href, location.href);
  if (url.origin !== location.origin) { location.assign(url.href); return; }
  if (url.href === location.href) return;
  if (replace) history.replaceState(null, "", url.href); else history.pushState(null, "", url.href);
  window.dispatchEvent(new Event(NAVIGATE));
  if (url.hash) document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView();
  else window.scrollTo(0, 0);
}
const router = { push: (href: string) => navigate(href), replace: (href: string) => navigate(href, true), refresh: () => window.dispatchEvent(new Event(NAVIGATE)), back: () => history.back(), forward: () => history.forward(), prefetch: () => {} };
export function useRouter() { return router; }
export function usePathname() { return useLocation().split(/[?#]/)[0]; }
export function useSearchParams() { const location = useLocation(); return useMemo(() => new URL(location, window.location.origin).searchParams, [location]); }
export const RouteParams = createContext<Record<string, string>>({});
export function useParams<T extends Record<string, string>>() { return useContext(RouteParams) as T; }
