import { z } from "zod";

export const NOTE_COLORS = ["DEFAULT", "YELLOW", "GREEN", "BLUE", "PURPLE", "PINK"] as const;
// Other features (Daily Diary, Billing, Leave Requests, salary, attendance, regular tasks…) keep
// their data in the PersonalNote table under "<feature>:<owner>" ids. Notes written in My Notes
// get a cuid, which never has a colon, so the separator alone tells the two apart.
export const INTERNAL_NOTE_ID_SEPARATOR = ":";
export const isInternalNoteId = (id: string) => id.includes(INTERNAL_NOTE_ID_SEPARATOR);
export type PersonalNoteRow = {
  id: string; title: string; content: string; color: typeof NOTE_COLORS[number]; isPinned: boolean; createdAt: string; updatedAt: string;
};
const title = z.string().trim().max(200, "Keep the title under 200 characters.");
const content = z.string().max(20000, "Keep the note under 20,000 characters.");
export const personalNoteSchema = z.object({
  title: title.default(""), content: content.default(""), color: z.enum(NOTE_COLORS).default("DEFAULT"), isPinned: z.boolean().default(false),
}).strict().refine(note => !!(note.title.trim() || note.content.trim()), { message: "Write a title or note before saving.", path: ["content"] });
export const personalNotePatchSchema = z.object({
  title: title.optional(), content: content.optional(), color: z.enum(NOTE_COLORS).optional(), isPinned: z.boolean().optional(),
  updatedAt: z.string().datetime(),
}).strict().refine(note => [note.title, note.content, note.color, note.isPinned].some(value => value !== undefined), "Choose a change to save.");
export const personalNoteDeleteSchema = z.object({ confirm: z.literal(true), updatedAt: z.string().datetime() }).strict();
