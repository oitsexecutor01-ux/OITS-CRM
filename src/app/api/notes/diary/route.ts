import { NextResponse } from "next/server";
import { z } from "zod";
import { handleApiError } from "@/lib/api-helpers";
import { requireAuth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export interface DiaryEntry {
  date: string; // YYYY-MM-DD
  title: string;
  content: string;
  mood: "Great" | "Good" | "Neutral" | "Tough";
  updatedAt: string;
}

const diaryNoteId = (userId: string) => `daily-diary:${userId}`;

function parseDiary(raw: string | null | undefined): DiaryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DiaryEntry[]) : [];
  } catch {
    return [];
  }
}

const saveDiarySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format."),
  title: z.string().trim().max(200).default(""),
  content: z.string().trim().min(1, "Write something in your diary entry.").max(20000),
  mood: z.enum(["Great", "Good", "Neutral", "Tough"]).default("Good"),
});

const deleteDiarySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function GET() {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const note = await prisma.personalNote.findUnique({
      where: { id: diaryNoteId(user.id) },
      select: { content: true },
    });
    const entries = parseDiary(note?.content).sort((a, b) => b.date.localeCompare(a.date));
    return NextResponse.json({ entries }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const input = saveDiarySchema.parse(await request.json());
    const id = diaryNoteId(user.id);
    const note = await prisma.personalNote.findUnique({ where: { id }, select: { content: true } });
    const existing = parseDiary(note?.content);
    const entry: DiaryEntry = {
      date: input.date,
      title: input.title,
      content: input.content,
      mood: input.mood,
      updatedAt: new Date().toISOString(),
    };
    const next = [entry, ...existing.filter((e) => e.date !== input.date)].sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    await prisma.personalNote.upsert({
      where: { id },
      create: {
        id,
        organizationId: user.organizationId,
        ownerId: user.id,
        title: "Daily Diary",
        content: JSON.stringify(next),
      },
      update: { content: JSON.stringify(next) },
    });
    return NextResponse.json({ entry, entries: next });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(request: Request) {
  const { user, errorResponse } = await requireAuth();
  if (errorResponse) return errorResponse;
  try {
    const { date } = deleteDiarySchema.parse(await request.json());
    const id = diaryNoteId(user.id);
    const note = await prisma.personalNote.findUnique({ where: { id }, select: { content: true } });
    const next = parseDiary(note?.content).filter((e) => e.date !== date);
    await prisma.personalNote.upsert({
      where: { id },
      create: {
        id,
        organizationId: user.organizationId,
        ownerId: user.id,
        title: "Daily Diary",
        content: JSON.stringify(next),
      },
      update: { content: JSON.stringify(next) },
    });
    return NextResponse.json({ entries: next });
  } catch (error) {
    return handleApiError(error);
  }
}
