"use client";

import { PageHelp } from "@/components/PageHelp";
import { Settings } from "lucide-react";
import { DaylightDial } from "@/components/DaylightDial";
import { useTheme } from "@/components/ThemeProvider";

export default function SettingsPage() {
  const { theme } = useTheme();
  return (
    <div className="mx-auto max-w-4xl space-y-7">
      <div><div className="mb-2 flex items-center gap-2 text-sm font-medium text-indigo-600"><Settings className="h-4 w-4" /> Your workspace</div><h1 className="text-2xl font-bold text-slate-900">Settings<PageHelp page="settings" /></h1><p className="mt-2 text-sm text-slate-500">Make your CRM feel right for you.</p></div>
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 sm:p-8" aria-labelledby="appearance-heading">
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 id="appearance-heading" className="text-lg font-semibold text-slate-900">Appearance</h2>
            <p className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600" role="status">{theme === "dark" ? "Moonlight · Dark mode" : "Daylight · Light mode"}</p>
          </div>
          <DaylightDial />
          <p id="daylight-instructions" className="text-center text-xs leading-5 text-slate-500">Click to switch, or turn the dial to change between moonlight and daylight. Arrow keys also work. Your choice is saved on this browser.</p>
        </div>
      </section>
    </div>
  );
}
