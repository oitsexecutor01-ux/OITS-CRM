import { profileContacts, type ProfilePeople } from "./profile-contact";

export type ExportDataRow = {
  id: string; createdAt: string;
  owner: { name: string };
  company: { name: string; industry?: string | null; city?: string | null; website?: string | null; address?: string | null; state?: string | null; postalCode?: string | null; country?: string | null };
  payload: ProfilePeople & { remark?: string; service?: string; quotedAmount?: number | null; agreedScope?: string | null; acceptedQuoteRef?: string | null };
};

export function dataRecordsCsv(records: ExportDataRow[]) {
  const headers = ["Data ID", "Company Name", "Industry", "City", "Contact Name", "Job Title", "Phone", "Additional Numbers", "WhatsApp", "Additional WhatsApp", "Email", "Additional Emails", "Website", "Address", "State", "Postal Code", "Country", "Service", "Quoted Amount", "Quote Reference", "Scope / Notes", "Remark", "Owner", "Created At"];
  return csvRows([headers, ...records.map(record => {
    const contacts = profileContacts(record.payload);
    const people = (field: "name" | "jobTitle" | "phone" | "whatsappNumber" | "email") => contacts.map(person => person[field] || "").join("\n");
    return [record.id, record.company.name, record.company.industry, record.company.city, people("name"), people("jobTitle"), people("phone"), contacts.map(person => person.extraPhones?.join(", ") || "").join("\n"), people("whatsappNumber"), contacts.map(person => person.extraWhatsapps?.join(", ") || "").join("\n"), people("email"), contacts.map(person => person.extraEmails?.join(", ") || "").join("\n"), record.company.website, record.company.address, record.company.state, record.company.postalCode, record.company.country, record.payload.service, record.payload.quotedAmount, record.payload.acceptedQuoteRef, record.payload.agreedScope, record.payload.remark, record.owner.name, record.createdAt];
  })]);
}

export function csvRows(rows: unknown[][]) {
  const escape = (value: unknown) => {
    let text = value == null ? "" : String(value);
    if (/^[\s]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  };
  return "\uFEFF" + rows.map(row => row.map(escape).join(",")).join("\r\n");
}

export function downloadDataRecords(records: ExportDataRow[], fileName = "filtered-data.csv") {
  downloadCsv(dataRecordsCsv(records), fileName);
}

export function downloadCsv(csv: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = fileName; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
