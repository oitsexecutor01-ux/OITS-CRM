import { withRealtime } from "@/lib/realtime/publish";
import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { ApiError, handleApiError } from "@/lib/api-helpers";
import { personalNotes } from "@/lib/personal-notes-server";
import { isInternalNoteId, personalNoteSchema, personalNotePatchSchema, personalNoteDeleteSchema } from "@/lib/personal-notes";
import { prisma } from "@/lib/prisma";

type Context = { params: Promise<{ id: string }> };
const privateHeaders = { "Cache-Control": "private, no-store" };

// Deleting or editing another feature's record here would wipe its data (e.g. every invoice).
async function readNoteId(params: Context["params"]) {
  const { id } = await params;
  if (isInternalNoteId(id)) throw new ApiError("Note not found.", 404);
  return id;
}

export async function GET(_request: Request, { params }: Context) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const id = await readNoteId(params);
    const note = await personalNotes().findFirst({ where: { id, ownerId: user.id }, omit: { ownerId: true } });
    if (!note) throw new ApiError("Note not found.", 404);
    return NextResponse.json({ note }, { headers: privateHeaders });
  } catch (error) { return handleApiError(error); }
}

async function PATCHHandler(request: Request, { params }: Context) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const id = await readNoteId(params);
    const { updatedAt, ...changes } = personalNotePatchSchema.parse(await request.json());
    const note = await prisma.$transaction(async tx => {
      const model = personalNotes(tx);
      const existing = await model.findFirst({ where: { id, ownerId: user.id } });
      if (!existing) throw new ApiError("Note not found.", 404);
      const data = personalNoteSchema.parse({ title: existing.title, content: existing.content, color: existing.color, isPinned: existing.isPinned, ...changes });
      const changed = await model.updateMany({ where: { id, ownerId: user.id, updatedAt: new Date(updatedAt) }, data });
      if (!changed.count) throw new ApiError("This note changed in another window. Reopen the latest note before saving again.", 409);
      return model.findFirst({ where: { id, ownerId: user.id }, omit: { ownerId: true } });
    }, { maxWait: 10000, timeout: 30000 });
    return NextResponse.json({ note }, { headers: privateHeaders });
  } catch (error) { return handleApiError(error); }
}

async function DELETEHandler(request: Request, { params }: Context) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const id = await readNoteId(params);
    const { updatedAt } = personalNoteDeleteSchema.parse(await request.json());
    const model = personalNotes();
    const deleted = await model.deleteMany({ where: { id, ownerId: user.id, updatedAt: new Date(updatedAt) } });
    if (!deleted.count) {
      if (!await model.findFirst({ where: { id, ownerId: user.id }, select: { id: true } })) throw new ApiError("Note not found.", 404);
      throw new ApiError("This note changed in another window. Reopen the latest note before deleting it.", 409);
    }
    return NextResponse.json({ deleted: true }, { headers: privateHeaders });
  } catch (error) { return handleApiError(error); }
}

export const PATCH = withRealtime("notes", PATCHHandler);
export const DELETE = withRealtime("notes", DELETEHandler);
