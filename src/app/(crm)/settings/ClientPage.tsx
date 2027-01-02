"use client";

import { CallSoundSettings } from "@/components/ChatCalls";
import { CompanyWorkspace } from "@/components/CompanyWorkspace";
import { CategoryChangeRequestCard } from "@/components/CategoryChangeRequestCard";
import { AlertSoundSettings } from "@/components/AlertSoundSettings";
import { CelebrationSettings } from "@/components/CelebrationSettings";
import { PushNotifications } from "@/components/PushNotifications";
import { PageHelp } from "@/components/PageHelp";
import { Check, Moon, Palette, Settings, Sun } from "lucide-react";
import { COLOR_THEMES } from "@/lib/color-themes";
import { DaylightDial } from "@/components/DaylightDial";
import { useTheme } from "@/components/ThemeProvider";

export default function SettingsPage() {
  const { theme, setTheme, colorTheme, setColorTheme } = useTheme();
  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div><div className="mb-2 flex items-center gap-2 text-sm font-medium text-indigo-600"><Settings className="h-4 w-4" /> Your workspace</div><h1 className="text-2xl font-bold text-slate-900">Settings<PageHelp page="settings" /></h1><p className="mt-2 text-sm text-slate-500">Make your CRM feel right for you.</p></div>
      <CompanyWorkspace />
      <CategoryChangeRequestCard />
      <PushNotifications />
      <AlertSoundSettings />
      <CelebrationSettings />
      <CallSoundSettings />
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 sm:p-8" aria-labelledby="appearance-heading">
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="appearance-heading" className="text-lg font-semibold text-slate-900">Appearance</h2>
            <div className="flex items-center gap-3">
              <p className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600" role="status">{theme === "dark" ? "Moonlight · Dark mode" : "Daylight · Light mode"}</p>
              <button
                type="button"
                role="switch"
                aria-checked={theme === "dark"}
                aria-label="Dark mode"
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring ${theme === "dark" ? "border-primary bg-primary" : "border-border bg-muted"}`}
              >
                <span className={`flex h-6 w-6 items-center justify-center rounded-full bg-card text-card-foreground shadow-sm transition-transform motion-reduce:transition-none ${theme === "dark" ? "translate-x-7" : "translate-x-1"}`}>
                  {theme === "dark" ? <Moon className="h-3.5 w-3.5" aria-hidden="true" /> : <Sun className="h-3.5 w-3.5" aria-hidden="true" />}
                </span>
              </button>
            </div>
          </div>
          <DaylightDial />
          <p id="daylight-instructions" className="text-center text-xs leading-5 text-slate-500">Click to switch, or turn the dial to change between moonlight and daylight. Arrow keys also work. Your choice is saved on this browser.</p>
        </div>
      </section>
      <section className="rounded-3xl border border-slate-200 bg-white p-5 sm:p-8" aria-labelledby="colors-heading">
        <h2 id="colors-heading" className="flex items-center gap-2 text-lg font-semibold text-slate-900"><Palette className="h-5 w-5" /> Color theme</h2>
        <p className="mt-2 text-sm text-slate-500">Choose your workspace colors. Applies instantly in light and dark mode, and is saved for your staff account on this browser.</p>
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" role="group" aria-label="Workspace color themes">
          {COLOR_THEMES.map(palette => (
            <button key={palette.id} type="button" aria-pressed={colorTheme === palette.id} onClick={() => setColorTheme(palette.id)} className={`overflow-hidden rounded-2xl border-2 text-left transition hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring ${colorTheme === palette.id ? "border-primary" : "border-border"}`}>
              <span className="flex h-24 items-start justify-end p-4" style={{ backgroundColor: palette.colors[0] }} aria-hidden="true">
                {palette.colors.map(color => <span key={color} className="-ml-2 h-7 w-7 rounded-full border border-black/10" style={{ backgroundColor: color }} />)}
              </span>
              <span className="flex items-center justify-between gap-2 bg-card px-4 py-3 text-sm font-medium text-card-foreground">
                {palette.name}
                {colorTheme === palette.id && <Check className="h-4 w-4 text-primary-ink" aria-hidden="true" />}
              </span>
            </button>
          ))}
        </div>
        <p className="mt-4 text-xs text-muted-foreground" role="status" aria-live="polite">Selected: {COLOR_THEMES.find(palette => palette.id === colorTheme)?.name}</p>
      </section>
    </div>
  );
}
