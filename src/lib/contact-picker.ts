import type { ScanField, ScanValues } from "./form-scan";

export interface PickedContactInfo {
  name?: string;
  org?: string;
  phone?: string;
  email?: string;
}

export function parseVCardContact(vcfText: string): PickedContactInfo {
  const lines = vcfText.replace(/\r\n[ \t]/g, "").split(/\r?\n/);
  const info: PickedContactInfo = {};

  for (const rawLine of lines) {
    const colonIdx = rawLine.indexOf(":");
    if (colonIdx === -1) continue;
    const key = rawLine.slice(0, colonIdx).toUpperCase();
    const value = rawLine.slice(colonIdx + 1).trim();
    if (!value) continue;

    if (key === "FN" || key.startsWith("FN;")) {
      if (!info.name) info.name = value;
    } else if (key === "ORG" || key.startsWith("ORG;")) {
      if (!info.org) info.org = value.split(";")[0].trim();
    } else if (key === "TEL" || key.startsWith("TEL;")) {
      if (!info.phone) info.phone = value;
    } else if (key === "EMAIL" || key.startsWith("EMAIL;")) {
      if (!info.email) info.email = value;
    }
  }

  return info;
}

export function mapPickedContactToScanValues(
  contact: PickedContactInfo,
  allowedFields: readonly ScanField[],
): ScanValues {
  const allowed = new Set(allowedFields);
  const out: ScanValues = {};

  if (contact.name && allowed.has("contactName")) {
    out.contactName = contact.name.trim();
  }
  if (contact.org && allowed.has("companyName")) {
    out.companyName = contact.org.trim();
  }
  if (contact.phone) {
    const cleaned = contact.phone.trim();
    if (allowed.has("phone")) out.phone = cleaned;
    if (allowed.has("whatsappNumber")) out.whatsappNumber = cleaned;
  }
  if (contact.email && allowed.has("email")) {
    out.email = contact.email.trim();
  }

  return out;
}
