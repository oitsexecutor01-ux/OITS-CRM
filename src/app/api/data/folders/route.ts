import { withRealtime } from "@/lib/realtime/publish";
import { deleteData } from "@/lib/delete-data";
import { dataFolders } from "@/lib/data-folders";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth";
import { crmReadScopes } from "@/lib/org-access";
import { hasUserPermission } from "@/lib/rbac";
import { handleApiError } from "@/lib/api-helpers";

export async function GET(request: Request) {
  const { user, errorResponse } = await requireAuth("leads:read");
  if (errorResponse) return errorResponse;
  try {
    const scope = await crmReadScopes(user);
    const ownOnly = new URL(request.url).searchParams.get("own") === "true";
    const folders = await dataFolders().findMany({
      where: { ownerId: ownOnly ? user.id : scope.ownerIds },
      include: { owner: { select: { name: true } }, _count: { select: { records: { where: { ownerId: scope.ownerIds, company: scope.sheetCompany } } } } },
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    });
    return NextResponse.json({ folders });
  } catch (error) { return handleApiError(error); }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("imports:write");
  if (errorResponse) return errorResponse;
  if (!hasUserPermission(user, "leads:write")) return NextResponse.json({ error: "You cannot create Data folders." }, { status: 403 });
  try {
    const { name } = z.object({ name: z.string().trim().min(1, "Enter a folder name.").max(100) }).parse(await request.json());
    const folder = await dataFolders().create({ data: { name, ownerId: user.id }, include: { owner: { select: { name: true } }, _count: { select: { records: true } } } });
    return NextResponse.json({ folder }, { status: 201 });
  } catch (error) { return handleApiError(error); }
}

async function DELETEHandler(request: Request) {
  const { user, errorResponse } = await requireAuth("leads:write");
  if (errorResponse) return errorResponse;
  try {
    const { folderIds } = z.object({
      confirm: z.literal(true),
      folderIds: z.array(z.string().trim().min(1).max(128)).min(1).max(500).refine(ids => new Set(ids).size === ids.length, "Select each folder only once."),
    }).strict().parse(await request.json());
    return NextResponse.json(await deleteData(user, folderIds));
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("data", POSTHandler);
export const DELETE = withRealtime("data", DELETEHandler);
