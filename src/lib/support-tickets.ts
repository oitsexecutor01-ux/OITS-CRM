import { z } from "zod";

export const supportTicketSchema = z.object({
  category: z.enum(["COMPLAINT", "SUGGESTION"]),
  subject: z.string().trim().min(3, "Enter a subject of at least 3 characters.").max(160),
  message: z.string().trim().min(10, "Enter at least 10 characters of detail.").max(5000),
});

export type SupportTicketInput = z.infer<typeof supportTicketSchema>;
