import { z } from "zod";

export const FOLLOW_UP_TYPES = [
  { value: "CASUAL", label: "Casual follow-up" },
  { value: "IN_PERSON", label: "Appointment — In person" },
  { value: "CALL", label: "Call" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "EMAIL", label: "Email" },
  { value: "PAYMENT", label: "Payment follow-up" },
  { value: "ZOOM", label: "Zoom" },
  { value: "VR", label: "VR" },
] as const;
export const FOLLOW_UP_PURPOSES = [
  { value: "FOLLOW_UP", label: "Follow-up" },
  { value: "IN_DISCUSSION", label: "In discussion" },
  { value: "NEGOTIATION", label: "Negotiation" },
  { value: "PROPOSAL", label: "Proposal" },
  { value: "QUALIFIED", label: "Qualified" },
  { value: "OTHER", label: "Others" },
] as const;
export const followUpDetailsSchema = z.object({
  type: z.enum(["CASUAL", "IN_PERSON", "CALL", "WHATSAPP", "EMAIL", "PAYMENT", "ZOOM", "VR"]).default("CASUAL"),
  purpose: z.enum(["FOLLOW_UP", "IN_DISCUSSION", "NEGOTIATION", "PROPOSAL", "QUALIFIED", "OTHER"]).default("FOLLOW_UP"),
  purposeOther: z.string().trim().max(300).nullable().optional(),
  location: z.string().trim().max(300).nullable().optional(),
  endsAt: z.string().nullable().optional(),
  expectedClosingDate: z.union([z.iso.date(), z.literal("")]).nullable().optional(),
  timezone: z.string().trim().max(100).default("Asia/Kolkata"),
  contactTimezone: z.string().trim().max(100).nullable().optional(),
});
export const followUpDetailsPatchSchema = followUpDetailsSchema.partial().extend({
  type: followUpDetailsSchema.shape.type.removeDefault().optional(),
  purpose: followUpDetailsSchema.shape.purpose.removeDefault().optional(),
  timezone: followUpDetailsSchema.shape.timezone.removeDefault().optional(),
});
export function validateFollowUpPurpose(value: { purpose?: string; purposeOther?: string | null }, ctx: z.RefinementCtx) {
  if (value.purpose === "OTHER" && !value.purposeOther?.trim()) ctx.addIssue({ code: "custom", path: ["purposeOther"], message: "Enter a purpose when Others is selected." });
}
export function followUpTypeLabel(type?: string) { return FOLLOW_UP_TYPES.find(option => option.value === type)?.label || "Casual follow-up"; }
export function followUpPurposeLabel(purpose?: string, other?: string | null) {
  return purpose === "OTHER" ? other || "Others" : FOLLOW_UP_PURPOSES.find(option => option.value === purpose)?.label || "Follow-up";
}
