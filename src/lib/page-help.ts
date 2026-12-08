import { FOLLOW_UP_PURPOSES, FOLLOW_UP_TYPES } from "@/lib/follow-up-details";

export interface PageHelpContent {
  title: string;
  description: string;
  features: [string, string][];
  steps: string[];
  access?: string;
}

const teamAccess = "Available records and actions depend on your role and reporting team. Use the team filters where available to narrow the view.";

function help(title: string, description: string, features: [string, string][], steps: string[], access = teamAccess): PageHelpContent {
  return { title, description, features, steps, access };
}

export const PAGE_HELP: Record<string, PageHelpContent> = {
  dashboard: help("Dashboard", "Your daily overview of sales and team work.", [
    ["Summary cards", "Review the totals available to your account."],
    ["Quick Actions", "Open Data, Campaigns, Leads, Enquiry and Clients from the workflow shortcuts."],
    ["Calendar", "Review scheduled follow-ups and staff tasks. Use the calendar legend to identify each colour."],
  ], ["Review today's work and follow-ups.", "Open the relevant page from a shortcut or calendar item."]),
  data: help("Data", "Collect company and contact details before moving them into your sales pipeline.", [
    ["Add Data", "Save company details, contacts, services and location. Use front/back scan to help fill the form, then review the result."],
    ["Folders & import", "Create a folder first, then import records into it using Bulk Data Import."],
    ["Search & status", "Find records and set Hot, Warm or Cold when needed. New records can have an empty status."],
    ["Campaigns", "Move matching records to a campaign, then use Go to Lead inside the campaign to begin sales follow-up."],
  ], ["Add a record or import into a folder.", "Review contact details and update the status.", "Move the record to Leads when ready."]),
  "bulk-import": help("Bulk Data Import", "Import many Data records from a spreadsheet.", [
    ["Choose a folder", "Select the destination folder before importing."],
    ["Upload a file", "Choose an Excel (.xlsx, .xls) or CSV file."],
    ["Column mapping", "Check how your spreadsheet columns match CRM fields such as company, contact, email and mobile."],
    ["Review results", "Read the import result and any errors before retrying rows."],
  ], ["Create a folder on the Data page.", "Choose the folder and upload your file.", "Review the mapped fields, import and check the result."]),
  leads: help("Leads", "Track potential customers through the lead stages.", [
    ["Create a lead", "Add a lead directly or receive a record moved from Data."],
    ["Lead stages", "Track New, Proposal Send, Qualified and Quotation using the stage controls."],
    ["Follow-ups", "Schedule the next action and keep the company and contact details current."],
    ["Move forward", "Use the available workflow action to move a ready lead to Enquiry."],
  ], ["Find or add a lead.", "Update its stage and next follow-up.", "Move it to Enquiry when ready."]),
  enquiries: help("Enquiry Pipeline", "Manage active sales enquiries through negotiation and completion.", [
    ["Pipeline stages", "Track New, Proposal Send, Qualified, Quotation, Negotiation, Won and Repeat."],
    ["Enquiry details", "Open a record to review its company, services, value and activity."],
    ["Won & Repeat", "Use Go to Client for a won enquiry. Repeat sends the opportunity back to Leads."],
  ], ["Open an enquiry or add one.", "Keep the stage and follow-ups up to date.", "Use the appropriate workflow action when the outcome is known."]),
  clients: help("Clients", "Maintain customer profiles and delivery information.", [
    ["Client profile", "Save company, contact, service and required location details."],
    ["Search & details", "Find a client and open the profile to review related records and available actions."],
    ["Scan", "Use front/back scan to assist data entry, then verify the extracted details."],
  ], ["Search for an existing client before adding one.", "Complete the profile and location, then save.", "Open the profile to manage related work."]),
  "follow-ups": help("Follow-ups", "Schedule and track your next customer interaction.", [
    ["Type", `Choose ${FOLLOW_UP_TYPES.map(option => option.label).join(", ")}.`],
    ["Purpose", `Choose ${FOLLOW_UP_PURPOSES.map(option => option.label).join(", ")}. Enter a description for Others.`],
    ["Schedule & ownership", "Set the date and time. Reassign using the available controls when your role permits."],
    ["Progress", "Review pending interactions and update their status after taking action."],
  ], ["Choose the customer and schedule.", "Select Type and Purpose independently.", "Save, then update the follow-up after the interaction."]),
  tasks: help("Staff Tasks", "Assign work and track progress within your reporting team.", [
    ["Assign Task", "Choose an available team member, describe the work and set the deadline and priority."],
    ["Task details", "Review who assigned the task, who owns it and its current progress."],
    ["Status", "Update the task status as work progresses."],
  ], ["Open a task or use Assign Task if available.", "Review the instructions and deadline.", "Update progress and mark completed work accordingly."]),
  "daily-logs": help("Daily Logs", "Record daily work and review entries available to your reporting chain.", [
    ["Submit for approval", "New work starts as Pending approval. A reporting superior can approve it or return it with a remark."],
    ["Corrections", "Read the review remark, correct your entry and resubmit. Each submission and review remains in the history."],
    ["Start work", "After approval, use Start Work. You can then record time and update progress or completion."],
    ["Find entries", "Use search and the available date or staff filters to find a log."],
  ], ["Choose the work date and submit your plan.", "Correct and resubmit if changes are requested.", "Wait for approval, then start work and update progress."], "Your own logs and your reporting team's logs are shown. Only reporting superiors can approve; you cannot approve your own work."),
  campaigns: help("Campaigns", "Organise outreach around a saved set of Data records.", [
    ["Create campaign", "Create a campaign, open it and use Bulk Data Import to add spreadsheet records directly. You can also move existing search/filter results from Data."],
    ["Campaign records", "Open a campaign to work with the records added to it."],
    ["Manage", "Use the available edit and delete actions to maintain the campaign."],
  ], ["Create a campaign with a name and date.", "Search or filter Data, then move matching records into the campaign.", "Open it here to review the saved records."]),
  team: help("Team & Roles", "View your organisation and manage staff within your permissions.", [
    ["Team views", "Use the list or organisation tree to see reporting relationships."],
    ["Create members", "Select the role, department and reporting manager from the available options."],
    ["Manage accounts", "Use edit or delete only where your account has permission."],
  ], ["Review the reporting tree.", "Choose the correct reporting manager when creating or updating a member."], "Founder, CEO and Directors can create any role. General Managers can create roles below their level. Records follow the assigned reporting chain."),
  attendance: help("Attendance", "Check in and out and review attendance in India Standard Time.", [
    ["Check In / Out", "Allow location access when prompted. Location is captured when you mark attendance."],
    ["History", "Review check-in, check-out, locations and worked hours for the selected month."],
    ["Missing checkout", "A missed checkout is marked in history; it does not block the next day's check-in."],
  ], ["Check in at the start of your day.", "Check out when finished.", "Review history and any missing checkout entries."]),
  reports: help("Reports & Receipts", "Review management summaries, team performance and recorded payments.", [
    ["Report filters", "Choose the available filters to review a specific period or team."],
    ["Performance", "Review the visible sales and team summaries."],
    ["Receipts", "Search recorded receipts. Use Record Receipt when your role permits it."],
  ], ["Set the report filters.", "Review summaries and receipt details."]),
  "sheet-categories": help("My Sheets", "Connect assigned spreadsheets and review synchronised records.", [
    ["Connect", "Save the spreadsheet link and requested connection details."],
    ["My / Team Sheets", "Switch views to see your sheets or permitted team connections."],
    ["Sync", "Use Sync now when available and review its status. Open a category to browse its records."],
    ["Manage connection", "Authorised users can assign, edit, pause or delete a connection."],
  ], ["Enter the spreadsheet connection details and save.", "Run sync when the connection is ready.", "Open a category and search its records."]),
  notes: help("My Notes", "Keep personal notes inside your CRM account.", [
    ["Create & edit", "Write a note and save your changes."],
    ["Find & organise", "Search saved notes, pin important notes and choose a note colour."],
    ["Delete", "Remove a note when you no longer need it."],
  ], ["Create a note with a clear title.", "Save it and reopen it whenever needed."], "These notes are personal. Only you can see and manage your notes."),
  "group-chat": help("Group Chat", "Talk with department members and send personal messages.", [
    ["Department groups", "Groups and members are populated from the organisation's department setup."],
    ["Personal messages", "Select a member to open a direct conversation."],
    ["Conversations", "Select a conversation to read messages and send a reply."],
  ], ["Choose a department group or person.", "Read the conversation and send your message."], "Group access follows membership. Founders are included in department groups; direct messages are separate conversations."),
  settings: help("Settings", "Choose the appearance of your CRM workspace.", [
    ["Light & Dark", "Use the theme control to switch the workspace appearance."],
    ["Color theme", "Select a palette preview to apply its colors instantly. Your color choice is saved separately for your staff account on this browser."],
  ], ["Choose your preferred theme.", "Use My Profile to manage account details or change your password."], "Theme preferences apply to your workspace view."),
  profile: help("My Profile", "Review your account, contacts and reporting information.", [
    ["Account details", "Review your name, role, department and reporting information."],
    ["Contacts", "Update the editable contact fields and save your changes."],
    ["Password", "Use Change Password and complete the required fields."],
  ], ["Review your account details.", "Update available fields or change your password and save."], "Organisation roles and reporting relationships are managed through the authorised Team & Roles controls."),
  companies: help("Companies", "Manage organisations and their associated customer information.", [
    ["Search & add", "Search before creating a company to avoid duplicate entries."],
    ["Company profile", "Open a company to review its contacts, location and related sales activity."],
  ], ["Find or add a company.", "Open its profile to review and update the available details."]),
  contacts: help("Contacts", "Maintain the people you communicate with at each company.", [
    ["Contact details", "Save the person's company, role, phone, WhatsApp and email where available."],
    ["Communication", "Use the displayed call or WhatsApp shortcuts to contact the person."],
  ], ["Find or add a contact linked to the right company.", "Verify contact details before using communication shortcuts."]),
  import: help("Excel / CSV Import", "Map spreadsheet data into the CRM using the available import options.", [
    ["File & mapping", "Choose your spreadsheet and check the destination fields for each column."],
    ["Review", "Check the preview and import result for missing values or rejected rows."],
    ["Data folder import", "For folder-based Data uploads, use Bulk Data Import instead."],
  ], ["Select the file and available import destination.", "Review the mapping and preview.", "Import and check the results before retrying."]),
  reminders: help("Reminders", "Review reminders and background delivery status.", [
    ["Scheduled work", "Review reminder times, statuses and related records."],
    ["Delivery status", "Use the status information to identify pending or failed reminders."],
  ], ["Find the relevant reminder.", "Review its schedule and delivery status."], "Reminder delivery depends on the configured background worker and messaging connections. Visible records follow your account permissions."),
  handoffs: help("Delivery Handoffs", "Track delivery work after a sale is handed to the delivery team.", [
    ["Status filters", "Filter Pending Handoff, In Progress, On Hold or Completed."],
    ["Update delivery", "Open the available edit controls to update ownership, status and delivery details."],
  ], ["Find the relevant handoff.", "Review its owner and delivery details.", "Update progress as delivery work proceeds."]),
  integrations: help("Integrations & Activity Logs", "Review connected communication services and their recent activity.", [
    ["Connection status", "Review the integration status displayed on this page."],
    ["Activity", "Inspect recent WhatsApp messages, AI call records and integration logs."],
  ], ["Check the relevant service status.", "Review recent activity to investigate a failed or missing interaction."]),
  services: help("Categories & Services", "Maintain shared service choices used across the CRM.", [
    ["Edit catalogue", "Maintain the service categories and their options."],
    ["Hide old options", "Hide retired options to preserve existing records."],
    ["Save / Reload", "Save your changes. Reload fetches the current catalogue and can discard unsaved edits."],
  ], ["Update the relevant category or service.", "Review the changes, then choose Save changes."], "Only authorised accounts can manage this shared catalogue."),
  "client-map": help("Client Map", "View saved client and company locations.", [
    ["Map locations", "Review records with saved location details."],
    ["Refresh", "Reload the map after location details change."],
    ["Add Client", "Open Clients to add a profile and its location."],
  ], ["Review the map and available filters.", "Open a location to inspect its details."], "Locations follow your account and reporting team access."),
  oculix: help("Oculix AI Pending Records", "Review incoming AI records before entering them into the CRM.", [
    ["Review", "Read the sender, company, contact information and conversation summary."],
    ["Enter to CRM", "Verify the details and complete the confirmation before saving."],
    ["Reject", "Reject records that should not be entered."],
  ], ["Open a pending record.", "Verify its information.", "Confirm entry to the CRM or reject it."], "Only Founder / Admin can review these pending records."),
};

PAGE_HELP["client-detail"] = help("Client Profile", "Review this customer's profile and related delivery work.", [
  ["Profile & contacts", "Review the saved company, contacts, services and location."],
  ["Related activity", "Review the related records and activity shown for this client."],
  ["Update", "Use the available profile and workflow actions when your role permits."],
], ["Review this client's details.", "Update the relevant information or open a related record."]);

PAGE_HELP["company-detail"] = help("Company Profile", "Review one company's details and related CRM records.", [
  ["Company information", "Review saved contact and location information."],
  ["Related records", "Review the sales records and activity linked to this company."],
  ["Actions", "Use the available communication and editing controls for this company."],
], ["Check the company and contact details.", "Open related records or use an available action."]);

PAGE_HELP["enquiry-detail"] = help("Enquiry Details", "Manage the details and progress of this sales opportunity.", [
  ["Opportunity", "Review the linked company, services, value and owner."],
  ["Progress & activity", "Review the current stage and recorded activity. Use the available workflow actions to move it forward."],
], ["Review the enquiry details and current stage.", "Update the opportunity using the available actions."]);

PAGE_HELP["campaign-detail"] = help("Campaign Records", "Work with the Data records saved to this campaign.", [
  ["Saved records", "Review and search the records associated with this campaign. Use Bulk Data Import to save spreadsheet records directly into this campaign and Data."],
  ["Outreach", "Use the available record actions and contact shortcuts for your outreach."],
], ["Review the campaign name, date and status.", "Find a saved record and take the next available action."]);
