import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { handleApiError } from "@/lib/api-helpers";
import { personalNotes } from "@/lib/personal-notes-server";
import { personalNoteSchema } from "@/lib/personal-notes";

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    // Personal notes deliberately never use reporting-team or leadership scopes.
    const notes = await personalNotes().findMany({ where: { ownerId: user.id }, orderBy: [{ isPinned: "desc" }, { updatedAt: "desc" }, { id: "asc" }], omit: { ownerId: true } });
    return NextResponse.json({ notes }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

async function POSTHandler(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const input = personalNoteSchema.parse(await request.json());
    const note = await personalNotes().create({ data: { ...input, ownerId: user.id }, omit: { ownerId: true } });
    return NextResponse.json({ note }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return handleApiError(error); }
}

export const POST = withRealtime("notes", POSTHandler);
