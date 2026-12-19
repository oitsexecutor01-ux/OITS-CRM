"use client";

import Link from "next/link";
import { Upload } from "lucide-react";
import { useAuth } from "./AppShell";
import { hasUserPermission } from "@/lib/rbac";

export function BulkDataImportLink({ folderId = "", campaignId = "", disabled = false, disabledTitle }: { folderId?: string; campaignId?: string; disabled?: boolean; disabledTitle?: string }) {
  const { user } = useAuth();
  if (!user || !hasUserPermission(user, "imports:write") || !hasUserPermission(user, "leads:write")) return null;
  if (disabled) {
    return <button type="button" disabled title={disabledTitle} className="inline-flex cursor-not-allowed items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white opacity-50"><Upload className="h-4 w-4" />Bulk Data Import</button>;
  }
  const params = new URLSearchParams({ ...(folderId ? { folderId } : {}), ...(campaignId ? { campaignId } : {}) });
  return <Link href={`/bulk-import${params.size ? `?${params}` : ""}`} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"><Upload className="h-4 w-4" />Bulk Data Import</Link>;
}
