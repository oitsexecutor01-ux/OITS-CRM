export const CRM_MODULES = [
  { id: "dashboard", label: "Dashboard", routes: ["/"], api: ["dashboard"] },
  { id: "data", label: "Data", routes: ["/data"], api: ["data"] },
  { id: "companies", label: "Campaign", routes: ["/companies"], api: ["companies"] },
  { id: "contacts", label: "Contacts", routes: ["/contacts"], api: ["contacts"] },
  { id: "leads", label: "Leads", routes: ["/leads"], api: ["leads"] },
  { id: "quotations", label: "Quotations", routes: ["/quotations"], api: ["quotations"] },
  { id: "enquiries", label: "Enquiry Pipeline", routes: ["/enquiries"], api: ["enquiries"] },
  { id: "clients", label: "Clients", routes: ["/clients"], api: ["clients"] },
  { id: "follow-ups", label: "Follow-ups", routes: ["/follow-ups"], api: ["follow-ups"] },
  { id: "reminders", label: "Reminders", routes: ["/reminders"], api: ["reminders"] },
  { id: "today-calendar", label: "Calendar", routes: ["/today-calendar", "/appointments"], api: ["calendar", "appointments"] },
  { id: "tasks", label: "Staff Tasks", routes: ["/tasks"], api: ["tasks"] },
  { id: "notes", label: "My Notes", routes: ["/notes", "/daily-diary"], api: ["notes"] },
  { id: "reports", label: "Reports", routes: ["/reports"], api: ["reports"] },
  { id: "team", label: "Team & Roles", routes: ["/team"], api: ["users", "team"] },
  { id: "services", label: "Categories & Services", routes: ["/services", "/sheet-categories"], api: ["services", "service-catalog", "sheet-categories"] },
  { id: "finance", label: "Finance", routes: ["/finance"], api: ["finance"] },
  { id: "campaigns", label: "Campaigns & Import", routes: ["/campaigns", "/bulk-import", "/import"], api: ["campaigns", "bulk-import", "import"] },
  { id: "whatsapp", label: "WhatsApp Inbox", routes: ["/whatsapp"], api: ["whatsapp"] },
  { id: "group-chat", label: "OITS Chat", routes: ["/group-chat"], api: ["chat"] },
  { id: "attendance", label: "Attendance & Daily Logs", routes: ["/attendance", "/daily-logs"], api: ["attendance", "daily-logs"] },
  { id: "handoffs", label: "Delivery Handoffs", routes: ["/handoffs"], api: ["handoffs"] },
  { id: "production", label: "Production", routes: ["/production"], api: ["production"] },
  { id: "client-map", label: "Client Map", routes: ["/client-map"], api: ["client-map"] },
  { id: "oculix", label: "Oculix AI", routes: ["/oculix"], api: ["ai-assistant"] },
  { id: "integrations", label: "Integrations", routes: ["/integrations"], api: ["integrations"] },
  { id: "subscription", label: "Subscription", routes: ["/subscription"], api: ["subscription"] },
  { id: "settings", label: "Settings", routes: ["/settings"], api: ["workspace"] },
  { id: "profile", label: "My Profile", routes: ["/profile"], api: [] },
] as const;

export function moduleForPath(path: string): string | undefined {
  if (path === "/") return "dashboard";
  if (path.startsWith("/api/")) {
    const resource = path.split("/")[2];
    return CRM_MODULES.find(module => (module.api as readonly string[]).includes(resource))?.id;
  }
  return CRM_MODULES.find(module => module.routes.some(route => path === route || (route !== "/" && path.startsWith(`${route}/`))))?.id;
}

export function isModuleAllowed(path: string, disabledModules?: readonly string[] | null): boolean {
  const moduleId = moduleForPath(path);
  return !moduleId || !disabledModules?.includes(moduleId);
}
