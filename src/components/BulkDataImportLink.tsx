"use client";

import Link from "next/link";
import { Upload } from "lucide-react";
import { useAuth } from "./AppShell";
import { hasPermission } from "@/lib/rbac";

export function BulkDataImportLink({ folderId = "" }: { folderId?: string }) {
  const { user } = useAuth();
  if (!user || !hasPermission(user.role, "imports:write") || !hasPermission(user.role, "leads:write")) return null;
  return <Link href={folderId ? `/bulk-import?folderId=${encodeURIComponent(folderId)}` : "/bulk-import"} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"><Upload className="h-4 w-4" />Bulk Data Import</Link>;
}
