export const SIDEBAR_VISIBILITY_FEATURES = [
  { id: "whatsapp", label: "WhatsApp Inbox & Integrations", routes: ["/whatsapp", "/integrations"] },
  { id: "notes", label: "My Notes", routes: ["/notes", "/daily-diary"] },
  { id: "handoffs", label: "Delivery Handoffs", routes: ["/handoffs"] },
  { id: "leads", label: "Data, Leads & Campaigns", routes: ["/data", "/leads", "/campaigns"] },
  { id: "companies", label: "Campaign", routes: ["/companies"] },
  { id: "contacts", label: "Contacts", routes: ["/contacts"] },
  { id: "enquiries", label: "Enquiry Pipeline", routes: ["/enquiries"] },
  { id: "clients", label: "Clients", routes: ["/clients", "/client-map"] },
  { id: "followups", label: "Follow-ups", routes: ["/follow-ups"] },
  { id: "reminders", label: "Reminders", routes: ["/reminders"] },
  { id: "imports", label: "Bulk & Excel Import", routes: ["/bulk-import", "/import"] },
  { id: "reports", label: "Reports", routes: ["/reports"] },
] as const;

export type SidebarFeatureId = (typeof SIDEBAR_VISIBILITY_FEATURES)[number]["id"];

export const SIDEBAR_FEATURE_IDS = SIDEBAR_VISIBILITY_FEATURES.map((f) => f.id) as [
  SidebarFeatureId,
  ...SidebarFeatureId[],
];

export function isSidebarRouteHidden(
  href: string,
  hiddenSidebarItems?: readonly string[] | null,
): boolean {
  if (!hiddenSidebarItems?.length) return false;
  const hiddenSet = new Set(hiddenSidebarItems);
  for (const feature of SIDEBAR_VISIBILITY_FEATURES) {
    if (hiddenSet.has(feature.id) && (feature.routes as readonly string[]).includes(href)) {
      return true;
    }
  }
  return false;
}
