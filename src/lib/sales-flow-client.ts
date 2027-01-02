import { createClientSchema } from "./validators";
import { locationSchema } from "./location";

export const LEAD_PIPELINE = [
  { key: "NEW", label: "New" },
  { key: "PROPOSAL_SENT", label: "Proposal Send" },
  { key: "QUALIFIED", label: "Qualified" },
  { key: "QUOTATION", label: "Quotation" },
] as const;

// Keep legacy records visible without discarding their original saved status.
export function leadPipelineStage(status: string) {
  if (status === "CONTACTED") return "PROPOSAL_SENT";
  if (status === "UNQUALIFIED") return "NEW";
  return status;
}

export function savedSalesProfile(value: unknown) {
  const parsed = createClientSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// Service is optional on a lead, so its address must stay readable even when
// the rest of the sales profile is incomplete.
export function savedProfileLocation(value: unknown) {
  const parsed = locationSchema.safeParse((value as { location?: unknown } | null)?.location);
  return parsed.success ? parsed.data : null;
}

