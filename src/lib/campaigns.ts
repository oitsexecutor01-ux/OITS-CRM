import type { Permission } from "./rbac";
import { z } from "zod";

export const CAMPAIGN_CHANNELS = ["PHONE", "WHATSAPP", "EMAIL", "MULTI_CHANNEL", "OTHER"] as const;
export const CAMPAIGN_STATUSES = ["PLANNED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const;
export const CAMPAIGN_RECORD_TYPES = ["lead", "enquiry", "client"] as const;
export type CampaignRecordType = typeof CAMPAIGN_RECORD_TYPES[number];
export function campaignAllowsRecordType(source: string | null | undefined, type: CampaignRecordType) {
  return !source || source === type;
}
export const CAMPAIGN_RECORD_LABELS = { lead: "Leads", enquiry: "Enquiries", client: "Clients" } as const;
export function campaignSourceLabel(source: string | null | undefined) {
  switch (source) {
    case "lead": return "Lead";
    case "enquiry": return "Enquiry";
    case "client": return "Client";
    case "data": return "Data";
    default: return null;
  }
}

export const CAMPAIGN_RECORD_PERMISSIONS = {
  lead: "leads:read", enquiry: "enquiries:read", client: "clients:read",
} as const satisfies Record<CampaignRecordType, Permission>;
export const campaignRecordTypeSchema = z.enum(CAMPAIGN_RECORD_TYPES);
export const campaignRecordSelectionSchema = z.object({
  type: campaignRecordTypeSchema,
  ids: z.array(z.string().min(1).max(128)).min(1).max(1000)
    .refine(ids => new Set(ids).size === ids.length, "Duplicate records selected."),
}).strict();

export const campaignSchema = z.object({
  name: z.string().trim().min(2, "Enter a campaign name (at least 2 characters).").max(150),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid campaign date.").refine(value => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }, "Choose a valid campaign date."),
  channel: z.enum(CAMPAIGN_CHANNELS),
  status: z.enum(CAMPAIGN_STATUSES).default("PLANNED"),
  notes: z.string().trim().max(4000).default(""),
  crmSelection: campaignRecordSelectionSchema.optional(),
  recordIds: z.array(z.string().min(1).max(128)).max(50000)
    .refine(ids => new Set(ids).size === ids.length, "Duplicate Data records selected.").default([]),
}).strict();

export const campaignEditSchema = campaignSchema.omit({ recordIds: true, crmSelection: true }).required();

export const campaignMembersSchema = z.object({
  recordIds: campaignSchema.shape.recordIds.removeDefault().refine(ids => ids.length > 0, "No Data records selected."),
}).strict();

export function campaignRecordCountLabel(count: number) {
  return count === 1 ? "1 record" : `${count} records`;
}
