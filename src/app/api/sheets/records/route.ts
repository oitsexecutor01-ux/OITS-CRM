import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { sheetReadScope } from "@/lib/org-access";
import { prisma } from "@/lib/prisma";
import { handleApiError } from "@/lib/api-helpers";
import type { SheetRecord } from "@/lib/google-sheets-data";
export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  if (!user.orgRole && user.role !== "FOUNDER_ADMIN") return NextResponse.json({ error: "Ask your GM to set up your team account." }, { status: 403 });
  try {
    const params = new URL(request.url).searchParams;
    const categoryId = params.get("categoryId");
    if (!categoryId) return NextResponse.json({ error: "Select a category." }, { status: 400 });
    const category = await prisma.googleSheetCategory.findFirst({ where: { id: categoryId, connection: await sheetReadScope(user) } });
    if (!category) return NextResponse.json({ error: "Category not found." }, { status: 404 });
    const search = (params.get("search") || "").slice(0, 200).toLowerCase();
    const showRemoved = params.get("removed") === "true";
    const records = (category.records as unknown as SheetRecord[]).filter(record =>
      (showRemoved || !record.sourceRemoved) && (!search || Object.values(record.cells).some(value => value.toLowerCase().includes(search)))
    );
    const page = Math.max(1, Math.min(1000000, Math.floor(Number(params.get("page")) || 1)));
    const pageSize = 50;
    const columns = [...new Set([...category.columns, ...(showRemoved ? records.flatMap(record => Object.keys(record.cells)) : [])])];
    const pageRecords = records.slice((page - 1) * pageSize, page * pageSize);
    const links = await prisma.googleSheetCrmLink.findMany({ where: { categoryId, recordId: { in: pageRecords.map(record => record.recordId) } }, select: { recordId: true, companyId: true, contactId: true, clientId: true } });
    const linkMap = new Map(links.map(link => [link.recordId, link]));
    return NextResponse.json({ columns, records: pageRecords.map(record => ({ ...record, crm: linkMap.get(record.recordId) || null })), total: records.length, page, pageSize, sourceRemoved: category.sourceRemoved });
  } catch (error) { return handleApiError(error); }
}
