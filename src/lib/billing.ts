import { z } from "zod";

export interface BillingLineItem {
  service: string;
  qty: number;
  amount: number;
}

export interface BillingCompanyInfo {
  name: string;
  phone: string;
  address: string;
  email: string;
  founderName: string;
}

export interface BillingInvoice {
  id: string;
  invoiceNumber: string;
  organizationId: string;
  companyName: string;
  companyPhone: string;
  companyEmail: string;
  companyAddress: string;
  founderName: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  items: BillingLineItem[];
  subtotal: number;
  taxPercent: number;
  taxAmount: number;
  total: number;
  notes: string;
  status: "PAID" | "UNPAID";
  createdById: string;
  createdByName: string;
  createdAt: string;
}

export const billingLineItemSchema = z.object({
  service: z.string().trim().min(1, "Enter a service or item name.").max(200),
  qty: z.number().min(1).max(10000).default(1),
  amount: z.number().min(0).max(100_000_000),
});

export const createBillingInvoiceSchema = z.object({
  clientName: z.string().trim().min(1, "Enter client name.").max(150),
  clientPhone: z.string().trim().max(30).default(""),
  clientEmail: z.string().trim().max(150).default(""),
  items: z.array(billingLineItemSchema).min(1, "Add at least one service item.").max(50),
  taxPercent: z.number().min(0).max(100).default(0),
  notes: z.string().trim().max(500).default(""),
  status: z.enum(["PAID", "UNPAID"]).default("PAID"),
});

export function billingInvoicesNoteId(orgId: string): string {
  return `billing-invoices:${orgId}`;
}

export function parseBillingInvoices(raw: string | null | undefined): BillingInvoice[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BillingInvoice[]) : [];
  } catch {
    return [];
  }
}

export function calculateInvoiceTotals(items: ReadonlyArray<BillingLineItem>, taxPercent = 0) {
  const subtotal = Math.round(
    items.reduce((sum, item) => sum + Math.max(1, item.qty) * Math.max(0, item.amount), 0) * 100,
  ) / 100;
  const clampedTax = Math.max(0, Math.min(100, taxPercent));
  const taxAmount = Math.round(subtotal * (clampedTax / 100) * 100) / 100;
  const total = Math.round((subtotal + taxAmount) * 100) / 100;
  return { subtotal, taxAmount, total };
}

export function generateInvoiceNumber(existingCount: number, now = new Date()): string {
  const datePart = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(now)
    .replace(/-/g, "");
  return `BILL-${datePart}-${String(existingCount + 1).padStart(3, "0")}`;
}

export function formatBillingWhatsAppUrl(invoice: BillingInvoice): string {
  const lines = [
    `*${invoice.companyName}*`,
    invoice.founderName ? `Founder: ${invoice.founderName}` : "",
    invoice.companyPhone ? `Phone: ${invoice.companyPhone}` : "",
    invoice.companyEmail ? `Email: ${invoice.companyEmail}` : "",
    "",
    `*Invoice:* ${invoice.invoiceNumber}`,
    `*Client:* ${invoice.clientName}`,
    "",
    "*Services:*",
    ...invoice.items.map(
      (item, idx) =>
        `${idx + 1}. ${item.service} (${item.qty} × ₹${item.amount.toLocaleString("en-IN")}) = ₹${(item.qty * item.amount).toLocaleString("en-IN")}`,
    ),
    "",
    invoice.taxPercent > 0 ? `Tax (${invoice.taxPercent}%): ₹${invoice.taxAmount.toLocaleString("en-IN")}` : "",
    `*Total Amount:* ₹${invoice.total.toLocaleString("en-IN")}`,
    `*Status:* ${invoice.status}`,
  ].filter(Boolean);

  const digits = invoice.clientPhone.replace(/\D/g, "");
  const phonePrefix = digits.length >= 10 ? (digits.length === 10 ? `91${digits}` : digits) : "";
  const text = encodeURIComponent(lines.join("\n"));
  return phonePrefix ? `https://wa.me/${phonePrefix}?text=${text}` : `https://wa.me/?text=${text}`;
}
