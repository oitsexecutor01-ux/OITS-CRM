export const WORKFLOW_STEPS = ["DATA", "LEADS", "ENQUIRY", "CLIENTS"] as const;
export type WorkflowStep = typeof WORKFLOW_STEPS[number];
export const WORKFLOW_LABELS: Record<WorkflowStep, string> = { DATA: "Data", LEADS: "Leads", ENQUIRY: "Enquiry", CLIENTS: "Clients" };
export const WORKFLOW_PATHS: Record<WorkflowStep, string> = { DATA: "/data", LEADS: "/leads", ENQUIRY: "/enquiries", CLIENTS: "/clients" };
export const WORKFLOW_CHANGED = "crm-workflow-calendar-changed";
