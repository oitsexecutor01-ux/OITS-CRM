"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { colorThemeStorageKey, parseColorTheme, type ColorTheme } from "@/lib/color-themes";

type Theme = "light" | "dark";
const ThemeContext = createContext<{
  theme: Theme;
  setTheme: (theme: Theme) => void;
  colorTheme: ColorTheme;
  setColorTheme: (theme: ColorTheme) => void;
  setPreferenceUser: (userId: string | null) => void;
}>({ theme: "light", setTheme: () => {}, colorTheme: "honey-glow", setColorTheme: () => {}, setPreferenceUser: () => {} });
const STORAGE_KEY = "oits-crm-theme";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, updateTheme] = useState<Theme>("light");
  const [colorTheme, updateColorTheme] = useState<ColorTheme>("honey-glow");
  const preferenceUser = useRef<string | null>(null);

  const applyColorTheme = useCallback((next: ColorTheme) => {
    document.documentElement.dataset.palette = next;
    updateColorTheme(next);
  }, []);

  const setPreferenceUser = useCallback((userId: string | null) => {
    preferenceUser.current = userId;
    let saved: string | null = null;
    try { if (userId) saved = localStorage.getItem(colorThemeStorageKey(userId)); } catch { /* Storage may be disabled. */ }
    applyColorTheme(parseColorTheme(saved));
  }, [applyColorTheme]);

  const setColorTheme = (next: ColorTheme) => {
    const valid = parseColorTheme(next);
    applyColorTheme(valid);
    try {
      if (preferenceUser.current) localStorage.setItem(colorThemeStorageKey(preferenceUser.current), valid);
    } catch { /* Keep working when storage is unavailable. */ }
  };

  useEffect(() => {
    const sync = () => updateTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
    sync();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || (preferenceUser.current && event.key === colorThemeStorageKey(preferenceUser.current))) {
        applyColorTheme(parseColorTheme(event.newValue));
      }
      if (event.key !== STORAGE_KEY) return;
      const next = event.newValue === "dark" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      updateTheme(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [applyColorTheme]);

  const setTheme = (next: Theme) => {
    document.documentElement.dataset.theme = next;
    updateTheme(next);
    try { localStorage.setItem(STORAGE_KEY, next); } catch { /* Keep working when storage is unavailable. */ }
  };

  return <ThemeContext.Provider value={{ theme, setTheme, colorTheme, setColorTheme, setPreferenceUser }}>{children}</ThemeContext.Provider>;
}

export function useTheme() { return useContext(ThemeContext); }
