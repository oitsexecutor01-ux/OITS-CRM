"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  DEFAULT_DASHBOARD_SHORTCUTS,
  dashboardShortcutsStorageKey,
  findDashboardShortcutByPath,
  parseDashboardShortcuts,
  toggleDashboardShortcut,
} from "@/lib/dashboard-shortcuts";
import { cn } from "@/lib/utils";

interface DashboardShortcutsContextValue {
  shortcuts: string[];
  isShortcutEnabled: (href: string) => boolean;
  toggleShortcut: (href: string, enabled?: boolean) => void;
}

const DashboardShortcutsContext = createContext<DashboardShortcutsContextValue>({
  shortcuts: [...DEFAULT_DASHBOARD_SHORTCUTS],
  isShortcutEnabled: (href) => DEFAULT_DASHBOARD_SHORTCUTS.includes(href),
  toggleShortcut: () => {},
});

export function useDashboardShortcuts() {
  return useContext(DashboardShortcutsContext);
}

export function DashboardShortcutsProvider({
  userId,
  children,
}: {
  userId?: string | null;
  children: ReactNode;
}) {
  const storageKey = userId ? dashboardShortcutsStorageKey(userId) : null;
  const [shortcuts, setShortcuts] = useState<string[]>([...DEFAULT_DASHBOARD_SHORTCUTS]);

  useEffect(() => {
    if (!storageKey) {
      setShortcuts([...DEFAULT_DASHBOARD_SHORTCUTS]);
      return;
    }
    try {
      setShortcuts(parseDashboardShortcuts(localStorage.getItem(storageKey)));
    } catch {
      setShortcuts([...DEFAULT_DASHBOARD_SHORTCUTS]);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!storageKey) return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) {
        setShortcuts(parseDashboardShortcuts(event.newValue));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [storageKey]);

  const toggleShortcut = useCallback(
    (href: string, enabled?: boolean) => {
      setShortcuts((current) => {
        const next = toggleDashboardShortcut(current, href, enabled);
        if (storageKey) {
          try {
            localStorage.setItem(storageKey, JSON.stringify(next));
          } catch {
            /* Storage may be disabled or full. */
          }
        }
        return next;
      });
    },
    [storageKey],
  );

  const isShortcutEnabled = useCallback(
    (href: string) => shortcuts.includes(href),
    [shortcuts],
  );

  const value = useMemo(
    () => ({ shortcuts, isShortcutEnabled, toggleShortcut }),
    [shortcuts, isShortcutEnabled, toggleShortcut],
  );

  return (
    <DashboardShortcutsContext.Provider value={value}>
      {children}
    </DashboardShortcutsContext.Provider>
  );
}

export function AddToDashboardCheckbox() {
  const pathname = usePathname();
  const { isShortcutEnabled, toggleShortcut } = useDashboardShortcuts();
  const [showHelp, setShowHelp] = useState(false);
  const shortcut = findDashboardShortcutByPath(pathname);

  if (!shortcut) return null;

  const checked = isShortcutEnabled(shortcut.href);

  return (
    <div className="mb-3 flex justify-end">
      <div className="flex flex-col items-center gap-1">
        <div className="relative inline-flex items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label="Add to Dashboard"
            onClick={() => toggleShortcut(shortcut.href, !checked)}
            className={cn(
              "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500",
              checked
                ? "border-lime-700/60 bg-lime-600"
                : "border-slate-300 bg-slate-200 dark:border-slate-600 dark:bg-slate-700",
            )}
          >
            <span
              className={cn(
                "inline-block h-5 w-5 rounded-full border bg-white shadow-xs transition-transform duration-200",
                checked
                  ? "translate-x-[21px] border-sky-600/80"
                  : "translate-x-[1px] border-slate-300",
              )}
            />
          </button>

          <div
            className="relative flex items-center"
            onMouseEnter={() => setShowHelp(true)}
            onMouseLeave={() => setShowHelp(false)}
          >
            <button
              type="button"
              aria-label="About Add to Dashboard"
              aria-expanded={showHelp}
              onClick={() => setShowHelp((open) => !open)}
              onFocus={() => setShowHelp(true)}
              onBlur={() => setShowHelp(false)}
              className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-neutral-700 text-[11px] font-bold text-white transition hover:bg-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:bg-neutral-500 dark:hover:bg-neutral-400"
            >
              ?
            </button>

            {showHelp && (
              <div
                role="tooltip"
                className="absolute right-0 bottom-full z-50 mb-2.5 w-64 rounded-sm border border-neutral-400/80 bg-[#ffffc7] px-3.5 py-2.5 text-xs font-medium leading-snug text-neutral-800 shadow-md"
              >
                This will appear as a button on your Dashboard. You can remove it anytime.
                <span
                  aria-hidden="true"
                  className="absolute right-[5px] -bottom-[6px] h-2.5 w-2.5 rotate-45 border-r border-b border-neutral-400/80 bg-[#ffffc7]"
                />
              </div>
            )}
          </div>
        </div>

        <span className="select-none text-[11px] font-semibold leading-none text-slate-700 dark:text-slate-200">
          Add to Dashboard
        </span>
      </div>
    </div>
  );
}
