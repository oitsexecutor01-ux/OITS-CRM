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
const PALETTE_STORAGE_KEY = "oits-crm-palette";

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, updateTheme] = useState<Theme>("light");
  const [colorTheme, updateColorTheme] = useState<ColorTheme>("honey-glow");
  const preferenceUser = useRef<string | null>(null);

  useEffect(() => {
    // Android/PWA browser chrome follows the active palette rather than the
    // static manifest's installation-time default. Use a dark surface at night.
    const root = document.documentElement;
    const styles = getComputedStyle(root);
    const color = styles.getPropertyValue(root.dataset.theme === "dark" ? "--background" : "--primary").trim();
    if (!color) return;
    // Convert CSS colors (including OKLCH) to sRGB hex for theme-color support.
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const pixels = context.getImageData(0, 0, 1, 1).data;
    const hex = `#${[pixels[0], pixels[1], pixels[2]].map(channel => channel.toString(16).padStart(2, "0")).join("")}`;
    const tags = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
    if (!tags.length) {
      const tag = document.createElement("meta");
      tag.name = "theme-color"; tag.content = hex;
      document.head.appendChild(tag);
    } else {
      tags.forEach(tag => { tag.content = hex; });
    }
    try { localStorage.setItem("oits-crm-theme-color", hex); } catch { /* Storage may be disabled. */ }
  }, [theme, colorTheme]);

  const applyColorTheme = useCallback((next: ColorTheme) => {
    document.documentElement.dataset.palette = next;
    updateColorTheme(next);
  }, []);

  const setPreferenceUser = useCallback((userId: string | null) => {
    preferenceUser.current = userId;
    if (!userId) return;
    let saved: string | null = null;
    try { saved = localStorage.getItem(colorThemeStorageKey(userId)); } catch { /* Storage may be disabled. */ }
    const next = parseColorTheme(saved);
    applyColorTheme(next);
    try { localStorage.setItem(PALETTE_STORAGE_KEY, next); } catch { /* Storage may be disabled. */ }
  }, [applyColorTheme]);

  const setColorTheme = (next: ColorTheme) => {
    const valid = parseColorTheme(next);
    applyColorTheme(valid);
    try {
      localStorage.setItem(PALETTE_STORAGE_KEY, valid);
      if (preferenceUser.current) localStorage.setItem(colorThemeStorageKey(preferenceUser.current), valid);
    } catch { /* Keep working when storage is unavailable. */ }
  };

  useEffect(() => {
    const sync = () => {
      updateTheme(document.documentElement.dataset.theme === "dark" ? "dark" : "light");
      try {
        const savedPalette = document.documentElement.dataset.palette || localStorage.getItem(PALETTE_STORAGE_KEY);
        if (savedPalette) applyColorTheme(parseColorTheme(savedPalette));
      } catch { /* Storage may be disabled. */ }
    };
    sync();
    const onStorage = (event: StorageEvent) => {
      if (event.key === PALETTE_STORAGE_KEY || event.key === null || (preferenceUser.current && event.key === colorThemeStorageKey(preferenceUser.current))) {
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
