export const WORKFLOW_STEPS = ["DATA", "LEADS", "ENQUIRY", "CLIENTS"] as const;
export type WorkflowStep = typeof WORKFLOW_STEPS[number];
export const WORKFLOW_LABELS: Record<WorkflowStep, string> = { DATA: "Data", LEADS: "Leads", ENQUIRY: "Enquiry", CLIENTS: "Clients" };
export const WORKFLOW_PATHS: Record<WorkflowStep, string> = { DATA: "/data", LEADS: "/leads", ENQUIRY: "/enquiries", CLIENTS: "/clients" };
export const WORKFLOW_CHANGED = "crm-workflow-calendar-changed";

export const FOLLOW_UP_SOURCES = ["DATA", "CAMPAIGNS", "LEADS", "ENQUIRY", "CLIENTS"] as const;
export const FOLLOW_UP_SOURCE_LABELS: Record<string, string> = {
  DATA: "Step 1: Data", CAMPAIGNS: "Step 2: Campaigns", LEADS: "Step 3: Leads", ENQUIRY: "Step 4: Enquiry", CLIENTS: "Step 5: Client",
};
export function followUpSourceLabel(row: { workflowOriginStep?: string | null; workflowStep?: string | null }) {
  return FOLLOW_UP_SOURCE_LABELS[row.workflowOriginStep || row.workflowStep || ""] || "General follow-up";
}
