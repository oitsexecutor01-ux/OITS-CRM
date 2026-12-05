import { z } from "zod";
import { companySchema, createClientSchema } from "./validators";

export const dataRecordStatusSchema = z.object({
  status: z.enum(["HOT", "WARM", "COLD"]).nullable(),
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
