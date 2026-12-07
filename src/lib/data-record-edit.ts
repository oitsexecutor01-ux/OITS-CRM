import { z } from "zod";
import { companySchema, createClientSchema, normalizePhone } from "./validators";

export const dataRecordStatusSchema = z.object({
  status: z.enum(["HOT", "WARM", "COLD"]).nullable(),
}).strict();

export const dataRecordCallSchema = z.object({
  action: z.literal("LOG_CALL"),
  phone: z.string().trim().max(40).transform(normalizePhone).refine(value => /^[1-9]\d{6,14}$/.test(value), "Choose a valid phone number."),
}).strict();

export const dataRecordRemarkSchema = z.object({
  remark: z.string().trim().max(4000, "Remark must be 4,000 characters or fewer."),
}).strict();

export const dataRecordEditSchema = z.object({
  companyName: companySchema.shape.name,
  industry: createClientSchema.shape.industry,
  city: createClientSchema.shape.city,
  website: createClientSchema.shape.website,
  contacts: createClientSchema.shape.contacts.unwrap(),
  primaryContactIndex: createClientSchema.shape.primaryContactIndex,
  service: createClientSchema.shape.service,
  quotedAmount: createClientSchema.shape.quotedAmount,
  acceptedQuoteRef: createClientSchema.shape.acceptedQuoteRef,
  agreedScope: createClientSchema.shape.agreedScope,
  preservedNotes: createClientSchema.shape.preservedNotes,
}).strict().superRefine((value, ctx) => {
  const result = createClientSchema.safeParse({ ...value, mode: "NEW_COMPANY" });
  if (!result.success) for (const issue of result.error.issues) ctx.addIssue({ code: "custom", path: issue.path, message: issue.message });
});
