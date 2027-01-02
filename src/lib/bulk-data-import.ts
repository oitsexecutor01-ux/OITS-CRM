import { z } from "zod";
import { MAX_EXTRA_PHONES, type ProfileContact } from "./profile-contact";
import { companySchema, createClientSchema, normalizeCompanyName, normalizePhone } from "./validators";

export const BULK_MAX_ROWS = 10000;
export const BULK_BATCH_SIZE = 100;
export const BULK_MAX_BYTES = 20 * 1024 * 1024;
export const BULK_FILE_ACCEPT = ".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv";
const spreadsheetTypes = new Set([
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel", "text/csv", "application/csv",
]);

export function validateBulkFile(file: Pick<File, "name" | "size" | "type">) {
  // Android document providers can supply a display name without an extension.
  const name = file.name.trim();
  const hasExtension = /\.[^.]+$/.test(name);
  if (!/\.(xlsx|xls|csv)$/i.test(name) && (hasExtension || !spreadsheetTypes.has(file.type.toLowerCase()))) {
    throw new Error(`“${name}” is not an Excel or CSV file. Choose a .xlsx, .xls or .csv file.`);
  }
  if (!file.size) throw new Error(`“${name}” is empty. Choose a file containing spreadsheet data.`);
  if (file.size > BULK_MAX_BYTES) {
    throw new Error(`“${name}” is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is ${BULK_MAX_BYTES / 1024 / 1024} MB. Split the file and try again.`);
  }
}

export const BULK_FIELDS = [
  { key: "companyName", label: "Company Name", aliases: ["company", "business name", "organization", "organisation", "organization name", "organisation name", "business", "firm", "account name"] },
  { key: "contactName", label: "Contact Name", aliases: ["name", "contact person", "contact person name", "full name", "person name", "poc", "member name"] },
  { key: "phone", label: "Mobile Number", aliases: ["mobile", "phone", "contact number", "phone number", "mobile no", "phone no", "contact no", "telephone", "tel", "landline", "landline number", "landline no", "telephone number", "office phone"] },
  { key: "whatsappNumber", label: "WhatsApp Number", aliases: ["whatsapp", "whatsapp no"] },
  { key: "email", label: "Email", aliases: ["mail", "mail id", "email id", "email address", "e mail"] },
  { key: "website", label: "Website", aliases: ["web", "website url", "web url", "url"] },
  { key: "address", label: "Address", aliases: ["location", "business location", "street address", "company address"] },
  { key: "city", label: "City", aliases: ["town"] },
  { key: "state", label: "State", aliases: ["province"] },
  { key: "postalCode", label: "Postal Code", aliases: ["pin", "pincode", "pin code", "zip", "zip code"] },
  { key: "country", label: "Country", aliases: [] },
  { key: "industry", label: "Industry", aliases: ["sector", "business category", "category"] },
  { key: "jobTitle", label: "Job Title", aliases: ["designation", "position"] },
  { key: "service", label: "Service", aliases: ["services", "service required"] },
  { key: "notes", label: "Notes", aliases: ["remarks", "comments", "description"] },
] as const;
export type BulkField = typeof BULK_FIELDS[number]["key"];
export const MAX_EXTRA_CONTACTS = 5;
export type BulkExtraContact = { name: string; phone: string; whatsapp?: string; email?: string };
export type BulkRow = { rowNumber: number; extraPhones?: string[]; extraWhatsapps?: string[]; extraEmails?: string[]; extraContacts?: BulkExtraContact[] } & Record<BulkField, string>;
export type BulkPreviewRow = BulkRow & { errors: string[]; duplicateReasons: string[] };
export type BulkResult = BulkRow & { outcome: "IMPORTED" | "SKIPPED" | "FAILED"; reason: string };
export const MISSING_COMPANY_NAME = "Company not provided";
export const MISSING_CONTACT_NAME = "Name not provided";
export const bulkCompanyName = (row: BulkRow) => row.companyName.trim() || MISSING_COMPANY_NAME;

const headerKey = (value: string) => value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, "");
export function suggestBulkMapping(headers: string[]) {
  const mapping: Partial<Record<BulkField, string>> = {};
  for (const field of BULK_FIELDS) {
    const keys = [field.key, field.label, ...field.aliases].map(headerKey);
    const candidates = headers.filter(header => keys.includes(headerKey(header)));
    // Two plausible phone/name columns need a person's choice, never a guess.
    if (candidates.length === 1) mapping[field.key] = candidates[0];
  }
  return mapping;
}

export function detectBulkHeaderRow(values: unknown[][]) {
  const candidates = values.slice(0, 50).flatMap((cells, index) => {
    const headers = cells.map(value => String(value ?? "").trim());
    const mapping = suggestBulkMapping(headers);
    const score = Object.keys(mapping).length;
    // Require a company column plus multiple independent recognized fields.
    // Metadata/title rows and unknown headings never qualify by shape alone.
    return mapping.companyName && score >= 3 ? [{ rowNumber: index + 1, score, signature: JSON.stringify(headers.map(headerKey)) }] : [];
  }).sort((a, b) => b.score - a.score || a.rowNumber - b.rowNumber);
  const best = candidates[0];
  if (!best || candidates.some(candidate => candidate.score === best.score && candidate.signature !== best.signature)) return undefined;
  return best.rowNumber;
}

export function readBulkTable(values: unknown[][], headerRow?: number) {
  const detectedHeaderRow = headerRow === undefined ? detectBulkHeaderRow(values) : undefined;
  const selectedHeaderRow = headerRow ?? detectedHeaderRow;
  const populated = values.map((cells, index) => ({ cells: cells.map(value => String(value ?? "").trim()), rowNumber: index + 1 }))
    .filter(row => row.cells.some(Boolean) && (!selectedHeaderRow || row.rowNumber >= selectedHeaderRow));
  const first = populated.shift();
  if (!first || !populated.length) throw new Error("The sheet needs a header row and at least one data row.");
  if (selectedHeaderRow && first.rowNumber !== selectedHeaderRow) throw new Error("The selected header row is empty. Choose the row containing your column headings.");
  if (populated.length > BULK_MAX_ROWS) throw new Error(`Import up to ${BULK_MAX_ROWS.toLocaleString()} rows at a time.`);
  const width = Math.max(first.cells.length, ...populated.map(row => row.cells.length));
  if (width > 100) throw new Error("Import up to 100 columns at a time.");
  // Excel exports often contain empty spacer columns or a populated column
  // without a heading. Keep its cells aligned and let the user map it explicitly.
  const columns = Array.from({ length: width }, (_, index) => index)
    .filter(index => first.cells[index] || populated.some(row => row.cells[index]));
  const warnings: string[] = [];
  if (detectedHeaderRow && detectedHeaderRow > 1) warnings.push(`Column headings detected on row ${detectedHeaderRow}. Title and summary rows above it are excluded. Check the sample values before continuing.`);
  const reserved = new Set(first.cells.filter(value => value && value.length <= 200).map(headerKey));
  const manualHeaders = new Set<string>();
  const headers = columns.map(index => {
    const header = first.cells[index] || "";
    if (header && header.length <= 200) return header;
    const letter = index < 26 ? String.fromCharCode(65 + index) : `${String.fromCharCode(64 + Math.floor(index / 26))}${String.fromCharCode(65 + index % 26)}`;
    const base = `Column ${letter} (${header ? "long heading" : "no heading"})`;
    let generated = base;
    for (let suffix = 2; reserved.has(headerKey(generated)); suffix++) generated = `${base} ${suffix}`;
    reserved.add(headerKey(generated)); manualHeaders.add(generated);
    warnings.push(`${generated}: choose its CRM field manually or leave it unmapped.`);
    return generated;
  });
  if (new Set(headers.map(headerKey)).size !== headers.length) throw new Error("Column headers must be unique. Rename repeated headers before importing.");
  if (populated.some(row => row.cells.some(value => value.length > 4000))) throw new Error("A cell exceeds 4,000 characters. Shorten it before importing.");
  return {
    headers,
    headerRow: first.rowNumber,
    warnings,
    rows: populated.map(row => ({ rowNumber: row.rowNumber, cells: Object.fromEntries(headers.map((header, index) => [header, row.cells[columns[index]] || ""])) })),
    suggestedMapping: suggestBulkMapping(headers.filter(header => !manualHeaders.has(header))),
  };
}

const bulkFieldSchemas = Object.fromEntries(BULK_FIELDS.map(field => [field.key, z.string().trim().max(4000).default("")])) as Record<BulkField, z.ZodDefault<z.ZodString>>;
export const bulkRowSchema = z.object({
  rowNumber: z.number().int().positive(),
  extraPhones: z.array(z.string().trim().max(4000)).max(MAX_EXTRA_PHONES, `Map up to ${MAX_EXTRA_PHONES} additional numbers.`).optional(),
  extraWhatsapps: z.array(z.string().trim().max(4000)).max(MAX_EXTRA_PHONES, `Map up to ${MAX_EXTRA_PHONES} additional WhatsApp numbers.`).optional(),
  extraEmails: z.array(z.string().trim().max(4000)).max(MAX_EXTRA_PHONES, `Map up to ${MAX_EXTRA_PHONES} additional emails.`).optional(),
  extraContacts: z.array(z.object({ name: z.string().trim().max(4000).default(""), phone: z.string().trim().max(4000).default(""), whatsapp: z.string().trim().max(4000).optional(), email: z.string().trim().max(4000).optional() }))
    .max(MAX_EXTRA_CONTACTS, `Map up to ${MAX_EXTRA_CONTACTS} additional contact persons.`).optional(),
  ...bulkFieldSchemas,
});

export const bulkRequestSchema = z.object({
  reuseExisting: z.boolean().default(false),
  folderId: z.string().trim().min(1, "Choose a folder before importing.").max(128).optional(),
  campaignId: z.string().trim().min(1).max(128).optional(),
  fileName: z.string().trim().min(1).max(255),
  rows: z.array(bulkRowSchema).min(1).max(BULK_MAX_ROWS),
});

function distinctPhones(values: string[]) {
  const numbers = new Map<string, string>();
  for (const value of values.map(phone => phone.trim()).filter(Boolean)) {
    const key = normalizePhone(value) || value;
    if (!numbers.has(key)) numbers.set(key, value);
  }
  return [...numbers.values()];
}

function distinctEmails(values: string[]) {
  const emails = new Map<string, string>();
  for (const value of values.map(email => email.trim()).filter(Boolean)) if (!emails.has(value.toLowerCase())) emails.set(value.toLowerCase(), value);
  return [...emails.values()];
}

// Blank cells and repeats are dropped. When the main cell is blank, the first
// additional number or email becomes the main one so the contact stays reachable.
export function normalizeBulkContacts(input: BulkRow): BulkRow {
  const [phone = "", ...extraPhones] = distinctPhones([input.phone, ...(input.extraPhones ?? [])]);
  const [whatsappNumber = phone, ...extraWhatsapps] = distinctPhones([input.whatsappNumber, ...(input.extraWhatsapps ?? [])]);
  const row: BulkRow = { ...input, phone, whatsappNumber };
  if (extraWhatsapps.length) row.extraWhatsapps = extraWhatsapps;
  else delete row.extraWhatsapps;
  if (extraPhones.length) row.extraPhones = extraPhones;
  else delete row.extraPhones;
  const [email = "", ...extraEmails] = distinctEmails([input.email, ...(input.extraEmails ?? [])]);
  row.email = email;
  if (extraEmails.length) row.extraEmails = extraEmails;
  else delete row.extraEmails;
  const identity = (person: BulkExtraContact) => ({
    base: `${person.name.normalize("NFKC").trim().toLowerCase()}|${normalizePhone(person.phone) || person.phone.trim()}`,
    whatsapp: normalizePhone(person.whatsapp || person.phone), email: (person.email || "").toLowerCase(),
  });
  const seen = [identity({ name: row.contactName, phone, whatsapp: whatsappNumber, email })];
  const extraContacts: BulkExtraContact[] = [];
  for (const raw of input.extraContacts ?? []) {
    const person: BulkExtraContact = { name: raw.name.trim(), phone: raw.phone.trim() };
    if (raw.whatsapp?.trim()) person.whatsapp = raw.whatsapp.trim();
    if (raw.email?.trim()) person.email = raw.email.trim();
    if (!person.name && !person.phone && !person.whatsapp && !person.email) continue;
    // A repeated name and mobile is the same person unless their WhatsApp or email differs.
    const key = identity(person);
    if (seen.some(other => other.base === key.base && (!person.whatsapp || other.whatsapp === key.whatsapp) && (!person.email || other.email === key.email))) continue;
    seen.push(key);
    extraContacts.push(person);
  }
  if (extraContacts.length) row.extraContacts = extraContacts;
  else delete row.extraContacts;
  return row;
}

export function bulkProfile(row: BulkRow) {
  const hasContact = Boolean(row.contactName || row.phone || row.email || row.whatsappNumber || row.jobTitle);
  const main = hasContact ? {
    name: row.contactName || MISSING_CONTACT_NAME,
    phone: row.phone || null, email: row.email.toLowerCase() || null,
    whatsappNumber: row.whatsappNumber.trim() || row.phone || null, jobTitle: row.jobTitle || null,
    ...(row.extraPhones?.length ? { extraPhones: row.extraPhones } : {}),
    ...(row.extraWhatsapps?.length ? { extraWhatsapps: row.extraWhatsapps } : {}),
    ...(row.extraEmails?.length ? { extraEmails: row.extraEmails.map(email => email.toLowerCase()) } : {}),
  } : null;
  const contacts: ProfileContact[] = [...(main ? [main] : []), ...(row.extraContacts ?? []).map(person => ({
    name: person.name || MISSING_CONTACT_NAME, phone: person.phone || null, email: person.email?.toLowerCase() || null, whatsappNumber: person.whatsapp || person.phone || null, jobTitle: null,
  }))];
  const contact = contacts[0] ?? null;
  return {
    mode: "NEW_COMPANY" as const, companyName: bulkCompanyName(row), industry: row.industry, city: row.city,
    website: row.website, service: row.service || "General enquiry", preservedNotes: row.notes,
    contact, contacts, primaryContactIndex: contact ? 0 : undefined,
  };
}

const validBulkPhone = (value: string) => /^\+?[\d\s().-]+$/.test(value) && /^[1-9]\d{6,14}$/.test(normalizePhone(value));

// Columns offered for WhatsApp: a recognizable heading, or mostly phone numbers.
// Dates can have the same digit count, so they are excluded by shape.
export function bulkPhoneColumns(headers: string[], rows: { cells: Record<string, string> }[]) {
  const date = /^\d{1,4}[-./]\d{1,2}[-./]\d{1,4}$/;
  return headers.filter(header => {
    const values = rows.map(row => (row.cells[header] || "").trim()).filter(Boolean);
    const numbers = values.filter(value => validBulkPhone(value) && !date.test(value)).length;
    if (numbers) return numbers * 2 >= values.length;
    return !values.length && /mobile|phone|whatsapp|landline|contactn(o|um)/.test(headerKey(header));
  });
}

export function validateBulkRow(row: BulkRow) {
  const errors: string[] = [];
  if (!BULK_FIELDS.some(field => row[field.key].trim()) && !row.extraContacts?.length) errors.push("This row has no data. Add at least one value.");
  if (row.companyName && row.companyName.length < 2) errors.push("Company Name must have at least 2 characters when provided.");
  const profile = createClientSchema.safeParse(bulkProfile(row));
  if (!profile.success) errors.push(...profile.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`));
  for (const field of ["phone", "whatsappNumber"] as const) {
    if (row[field] && !validBulkPhone(row[field])) {
      errors.push(`${field === "phone" ? "Mobile / landline" : "WhatsApp"} number is invalid: “${row[field].slice(0, 60)}”. Use 7–15 digits with optional country/STD code, spaces, brackets or hyphens. Check the column mapping if this contains a city or other text.`);
    }
  }
  for (const phone of (row.extraContacts ?? []).flatMap(person => [person.phone, person.whatsapp || ""])) {
    if (phone && !validBulkPhone(phone)) errors.push(`Additional contact person's number is invalid: “${phone.slice(0, 60)}”. Use 7–15 digits, or check the column mapped to it.`);
  }
  for (const phone of row.extraWhatsapps ?? []) {
    if (!validBulkPhone(phone)) errors.push(`Additional WhatsApp number is invalid: “${phone.slice(0, 60)}”. Use 7–15 digits, or check the column mapped to it.`);
  }
  for (const phone of row.extraPhones ?? []) {
    if (!validBulkPhone(phone)) errors.push(`Additional mobile number is invalid: “${phone.slice(0, 60)}”. Use 7–15 digits, or check the column mapped to it.`);
  }
  for (const field of ["address", "state", "postalCode", "country"] as const) {
    const limit = field === "address" ? 1000 : field === "postalCode" ? 20 : 100;
    if (row[field].length > limit) errors.push(`${field} exceeds ${limit} characters.`);
  }
  if (!companySchema.shape.name.safeParse(row.companyName).success && row.companyName.length >= 2) errors.push("Company Name must be at most 160 characters.");
  return [...new Set(errors)];
}

export function bulkCompanyKey(name: string) {
  return normalizeCompanyName(name);
}

export type DuplicateIndex = {
  companies: Set<string>; phones: Set<string>; emails: Set<string>;
  reusableCompanies?: Map<string, string>;
  folderCompanies?: Set<string>;
};
// Every person becomes a saved contact, so later rows must match all of them.
const bulkContactPhones = (row: BulkRow) => [row.phone, row.whatsappNumber, ...(row.extraContacts ?? []).flatMap(person => [person.phone, person.whatsapp || ""])].filter(Boolean);
const bulkContactEmails = (row: BulkRow) => [row.email, ...(row.extraContacts ?? []).map(person => person.email || "")].filter(Boolean).map(email => email.toLowerCase());
export function rememberBulkRow(index: DuplicateIndex, row: BulkRow) {
  if (row.companyName.trim()) index.companies.add(bulkCompanyKey(row.companyName));
  for (const phone of bulkContactPhones(row)) index.phones.add(normalizePhone(phone));
  for (const email of bulkContactEmails(row)) index.emails.add(email);
}
export function analyzeBulkRows(rows: BulkRow[], existing: DuplicateIndex): BulkPreviewRow[] {
  const seen: DuplicateIndex = { companies: new Set(), phones: new Set(), emails: new Set() };
  return rows.map(input => {
    const row = normalizeBulkContacts(input);
    const errors = validateBulkRow(row);
    const duplicateReasons: string[] = [];
    const companyKey = bulkCompanyKey(row.companyName);
    if (row.companyName.trim() && existing.folderCompanies?.has(companyKey)) duplicateReasons.push("Company data already exists in the selected folder.");
    for (const [index, label] of [[existing, "CRM"], [seen, "this upload"]] as const) {
      if (label === "CRM" && row.companyName.trim() && existing.reusableCompanies?.has(companyKey)) continue;
      if (row.companyName.trim() && index.companies.has(companyKey)) duplicateReasons.push(`Company name already exists in ${label}.`);
      if (bulkContactPhones(row).some(phone => index.phones.has(normalizePhone(phone)))) duplicateReasons.push(`Phone number already exists in ${label}.`);
      if (bulkContactEmails(row).some(email => index.emails.has(email))) duplicateReasons.push(`Email already exists in ${label}.`);
    }
    // An invalid row must not block a later valid row with the same identity.
    if (!errors.length && !duplicateReasons.length) rememberBulkRow(seen, row);
    return { ...row, errors, duplicateReasons };
  });
}

export function bulkResultsCsv(results: BulkResult[]) {
  const escape = (value: string) => {
    // Spreadsheet formula injection also applies to exports containing rejected input.
    const safe = /^[\s]*[=+@-]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const extraColumns = Math.max(0, ...results.map(row => row.extraPhones?.length ?? 0));
  const extras = Array.from({ length: extraColumns }, (_, index) => `Mobile Number ${index + 2}`);
  const whatsappColumns = Math.max(0, ...results.map(row => row.extraWhatsapps?.length ?? 0));
  const whatsapps = Array.from({ length: whatsappColumns }, (_, index) => `WhatsApp Number ${index + 2}`);
  const emailColumns = Math.max(0, ...results.map(row => row.extraEmails?.length ?? 0));
  const emails = Array.from({ length: emailColumns }, (_, index) => `Email ${index + 2}`);
  const people = Array.from({ length: Math.max(0, ...results.map(row => row.extraContacts?.length ?? 0)) }, (_, index) => index);
  const fields = ["rowNumber", ...BULK_FIELDS.map(field => field.key), "outcome", "reason"] as const;
  return "\uFEFF" + [[...fields, ...extras, ...whatsapps, ...emails, ...people.flatMap(index => [`Contact Person ${index + 2}`, `Contact Person ${index + 2} Mobile`, `Contact Person ${index + 2} WhatsApp`, `Contact Person ${index + 2} Email`])].map(escape).join(","), ...results.map(row => [...fields.map(field => String(row[field] ?? "")), ...extras.map((_, index) => row.extraPhones?.[index] ?? ""), ...whatsapps.map((_, index) => row.extraWhatsapps?.[index] ?? ""), ...emails.map((_, index) => row.extraEmails?.[index] ?? ""), ...people.flatMap(index => [row.extraContacts?.[index]?.name ?? "", row.extraContacts?.[index]?.phone ?? "", row.extraContacts?.[index]?.whatsapp ?? "", row.extraContacts?.[index]?.email ?? ""])].map(escape).join(","))].join("\r\n");
}
