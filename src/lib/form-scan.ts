import { INDIA_CITIES, INDIA_STATES } from "./india-locations";

export const SCAN_FIELDS = {
  companyName: "Company name", contactName: "Contact name", jobTitle: "Designation",
  phone: "Phone", whatsappNumber: "WhatsApp", email: "Email", website: "Website",
  industry: "Industry", address: "Full address", city: "City", state: "State",
  postalCode: "Postal code", country: "Country", title: "Enquiry title", service: "Service",
  requirement: "Requirement / scope", quotedAmount: "Quoted amount", acceptedQuoteRef: "Quote reference",
  kickoffDate: "Kickoff date", targetDeliveryDate: "Delivery date", expectedDecisionDate: "Decision date",
} as const;
export type ScanField = keyof typeof SCAN_FIELDS;
export type ScanValues = Partial<Record<ScanField, string>>;
export const CONTACT_SCAN_FIELDS: readonly ScanField[] = ["contactName", "jobTitle", "phone", "whatsappNumber", "email"];
export const PROFILE_SCAN_FIELDS: readonly ScanField[] = ["companyName", "contactName", "jobTitle", "phone", "whatsappNumber", "email", "website", "industry", "address", "city", "state", "postalCode", "country", "service", "requirement", "quotedAmount", "acceptedQuoteRef", "kickoffDate", "targetDeliveryDate"];
export const LEAD_SCAN_FIELDS: readonly ScanField[] = ["companyName", "contactName", "jobTitle", "phone", "whatsappNumber", "email", "city", "industry"];
export const ENQUIRY_SCAN_FIELDS: readonly ScanField[] = ["companyName", "title", "service", "requirement", "quotedAmount", "expectedDecisionDate"];
export const DATE_SCAN_FIELDS: readonly ScanField[] = ["kickoffDate", "targetDeliveryDate", "expectedDecisionDate"];

const labels: Partial<Record<ScanField, string>> = {
  companyName: "company(?: name)?|business(?: name)?|organisation|organization|நிறுவனம்",
  contactName: "contact(?: person| name)?|name|person|பெயர்",
  jobTitle: "designation|job title|position|பதவி", phone: "phone|mobile|mob|tel(?:ephone)?|cell|தொலைபேசி",
  whatsappNumber: "whatsapp(?: number)?|wa", email: "e[ -]?mail|மின்னஞ்சல்",
  website: "website|web|url", industry: "industry|business category|category|தொழில்",
  address: "address|office address|முகவரி", city: "city|town|நகரம்", state: "state|மாநிலம்",
  postalCode: "pin(?:code| code)?|postal(?: code)?|zip(?: code)?", country: "country|நாடு",
  title: "enquiry(?: title)?|project(?: title)?|subject|title", service: "service(?:s)?|சேவை",
  requirement: "requirement|agreed scope|scope|description", quotedAmount: "grand total|quoted amount|quote amount|total amount|total|amount",
  acceptedQuoteRef: "quotation(?: no\.?| number| ref(?:erence)?)?|quote(?: no\.?| number| ref(?:erence)?)?",
  kickoffDate: "kickoff(?: date)?|start date", targetDeliveryDate: "delivery date|target date|due date",
  expectedDecisionDate: "decision date|expected decision date",
};
const fieldPatterns = Object.fromEntries(Object.entries(labels).map(([key, label]) => [key, new RegExp(`^(?:${label})\\s*(?:[:：=]|\\s[-–]\\s)\\s*(.+)$`, "iu")])) as Partial<Record<ScanField, RegExp>>;
const anyLabel = new RegExp(`^(?:${Object.values(labels).join("|")})\\s*[:：=]`, "iu");
const phonePattern = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,5}\)[\s.-]?)?\d[\d\s().-]{6,}\d/g;
function phone(value: string) {
  const matches = value.match(phonePattern) || [];
  return matches.find(item => { const length = item.replace(/\D/g, "").length; return length >= 10 && length <= 15; })?.trim();
}
function date(value: string) {
  let match = value.match(/\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (!match) {
    const indian = value.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/);
    if (indian) match = [indian[0], indian[3], indian[2], indian[1]];
  }
  if (!match) return undefined;
  const iso = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso ? iso : undefined;
}
function normalizedName(name: string) { return name.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, ""); }
export function matchScannedCompany<T extends { id: string; name: string }>(companies: T[], name?: string) {
  if (!name || !normalizedName(name)) return undefined;
  const matches = companies.filter(company => normalizedName(company.name) === normalizedName(name));
  return matches.length === 1 ? matches[0] : undefined;
}

export function extractScanFields(text: string): ScanValues {
  const lines = text.normalize("NFKC").split(/\r?\n/).map(line => line.trim().replace(/[\t ]+/g, " ")).filter(Boolean);
  const result: ScanValues = {};
  for (const [key, pattern] of Object.entries(fieldPatterns) as [ScanField, RegExp][]) {
    const index = lines.findIndex(line => pattern.test(line));
    if (index === -1) continue;
    const value = lines[index].match(pattern)![1].trim();
    if (key === "address" || key === "requirement") {
      const next: string[] = [];
      for (let i = index + 1; i < lines.length && next.length < 3 && !anyLabel.test(lines[i]); i++) next.push(lines[i]);
      result[key] = [value, ...next].join(", ");
    } else result[key] = value;
  }
  const email = text.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9.-]*[A-Z0-9])?\.[A-Z]{2,}/i)?.[0];
  if (email) result.email = email;
  const website = text.replace(/\S+@\S+/g, "").match(/(?:https?:\/\/|www\.)[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:\/[^\s]*)?/i)?.[0];
  if (website) result.website = website.replace(/[.,;)]$/, "");
  if (result.phone) result.phone = phone(result.phone);
  if (result.whatsappNumber) result.whatsappNumber = phone(result.whatsappNumber);
  // Never reinterpret totals, tax IDs, dates or postcode lines as phone numbers.
  if (!result.phone) {
    for (const line of lines.filter(line => !anyLabel.test(line) || /^(?:phone|mobile|mob|tel|cell)\b/i.test(line))) {
      if (/(?:gst|tax|invoice|quote|total|amount|date|pin|postal)/i.test(line)) continue;
      const found = phone(line); if (found) { result.phone = found; break; }
    }
  }
  if (result.quotedAmount) {
    // Current profile forms use INR; do not silently reinterpret a foreign currency.
    const numeric = result.quotedAmount.match(/^(?:INR|Rs\.?|₹)?\s*([\d,]+(?:\.\d{1,2})?)(?:\s*\/-)?(?:\s+only)?\s*$/i)?.[1].replace(/,/g, "");
    result.quotedAmount = numeric && Number.isFinite(Number(numeric)) && Number(numeric) >= 0 ? numeric : undefined;
  }
  for (const key of DATE_SCAN_FIELDS) if (result[key]) result[key] = date(result[key]!);
  if (!result.state) result.state = INDIA_STATES.find(state => new RegExp(`\\b${state}\\b`, "i").test(text));
  if (!result.city) {
    const cities = result.state ? INDIA_CITIES[result.state] || [] : Object.values(INDIA_CITIES).flat();
    result.city = cities.find(city => new RegExp(`\\b${city}\\b`, "i").test(text));
  }
  if (!result.postalCode) result.postalCode = text.match(/\b[1-9]\d{5}\b/)?.[0];
  if (!result.country && /\bindia\b/i.test(text)) result.country = "India";
  if (!result.jobTitle) result.jobTitle = lines.find(line => /^(?:(?:managing|general|sales|marketing|assistant|senior|junior)\s+)?(?:director|manager|executive|founder|ceo|proprietor|partner|engineer|consultant|president)(?:\s*[&/,].*)?$/i.test(line));
  if (!result.companyName) {
    const candidate = lines.find(line => !anyLabel.test(line) && line.length <= 160 && /\b(?:pvt|ltd|limited|llp|films|industries|enterprises|technologies|solutions|traders|jewellers|textiles|associates|agency|studio)\b/i.test(line) && !/@|https?:|www\.|\d{5}/i.test(line));
    if (candidate) result.companyName = candidate;
  }
  if (!result.contactName && result.jobTitle) {
    const index = lines.indexOf(result.jobTitle);
    const candidate = lines[index - 1];
    if (candidate && candidate !== result.companyName && !anyLabel.test(candidate) && /^[\p{L}][\p{L}\p{M} .'-]{1,119}$/u.test(candidate)) result.contactName = candidate;
  }
  return Object.fromEntries(Object.entries(result).filter(([, value]) => value?.trim()).map(([key, value]) => [key, value!.trim()])) as ScanValues;
}

export function selectScanValues(values: ScanValues, selected: readonly ScanField[], allowed: readonly ScanField[]): ScanValues {
  const result: ScanValues = {};
  for (const key of allowed) {
    const value = values[key]?.trim();
    if (!selected.includes(key) || !value) continue;
    const max = { companyName: 160, contactName: 120, jobTitle: 120, phone: 40, whatsappNumber: 40, email: 254, website: 255, industry: 100, address: 1000, city: 100, state: 100, postalCode: 20, country: 100, title: 180, service: 160, requirement: 4000, quotedAmount: 20, acceptedQuoteRef: 120, kickoffDate: 10, targetDeliveryDate: 10, expectedDecisionDate: 10 }[key];
    if (value.length > max) throw new Error(`${SCAN_FIELDS[key]} is too long. Shorten it before applying.`);
    if (key === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error("Check the scanned email address.");
    if (key === "website" && !/^(?:https?:\/\/)?(?:www\.)?[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?$/i.test(value)) throw new Error("Check the scanned website address.");
    if (key === "quotedAmount" && (!/^\d+(?:\.\d{1,2})?$/.test(value) || !Number.isFinite(Number(value)))) throw new Error("Check the quoted amount.");
    if (DATE_SCAN_FIELDS.includes(key) && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || date(value) !== value)) throw new Error(`Check ${SCAN_FIELDS[key].toLowerCase()}.`);
    result[key] = value;
  }
  return result;
}

export type ScanSide = "front" | "back";
export function mergeScanSides(front: ScanValues, back: ScanValues) {
  const values: ScanValues = { ...front };
  const conflicts: Partial<Record<ScanField, { front: string; back: string }>> = {};
  for (const key of Object.keys(SCAN_FIELDS) as ScanField[]) {
    if (!back[key]) continue;
    if (!front[key]) values[key] = back[key];
    else if (front[key]!.trim().toLocaleLowerCase() !== back[key]!.trim().toLocaleLowerCase()) conflicts[key] = { front: front[key]!, back: back[key]! };
  }
  return { values, conflicts };
}
