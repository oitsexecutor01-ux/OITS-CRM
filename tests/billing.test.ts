import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calculateInvoiceTotals,
  createBillingInvoiceSchema,
  formatBillingWhatsAppUrl,
  generateInvoiceNumber,
  type BillingInvoice,
} from "../src/lib/billing";

test("calculates invoice subtotal, tax, and total accurately", () => {
  const totals = calculateInvoiceTotals(
    [
      { service: "CRM Setup", qty: 1, amount: 5000 },
      { service: "Support", qty: 2, amount: 1500 },
    ],
    18,
  );
  assert.equal(totals.subtotal, 8000);
  assert.equal(totals.taxAmount, 1440);
  assert.equal(totals.total, 9440);
});

test("formats WhatsApp share URL with company header, services, and client phone", () => {
  const invoice: BillingInvoice = {
    id: "b1",
    invoiceNumber: "BILL-20261231-001",
    organizationId: "org1",
    companyName: "Sivan Films",
    companyPhone: "9876543210",
    companyEmail: "founder@sivanfilms.com",
    companyAddress: "Chennai",
    founderName: "Yuvaraj",
    clientName: "Acme Corp",
    clientPhone: "9123456789",
    clientEmail: "acme@example.com",
    items: [{ service: "Video Shoot", qty: 1, amount: 15000 }],
    subtotal: 15000,
    taxPercent: 0,
    taxAmount: 0,
    total: 15000,
    notes: "",
    status: "PAID",
    createdById: "u1",
    createdByName: "Yuvaraj",
    createdAt: "2026-12-31T05:00:00.000Z",
  };
  const url = formatBillingWhatsAppUrl(invoice);
  assert.ok(url.startsWith("https://wa.me/919123456789?text="));
  const decoded = decodeURIComponent(url.split("?text=")[1]);
  assert.ok(decoded.includes("Sivan Films"));
  assert.ok(decoded.includes("Founder: Yuvaraj"));
  assert.ok(decoded.includes("Video Shoot"));
  assert.ok(decoded.includes("15,000"));
});

test("validates billing invoice input and generates sequential invoice numbers", () => {
  assert.throws(() => createBillingInvoiceSchema.parse({
    clientName: "",
    items: [],
  }));
  const num = generateInvoiceNumber(4, new Date("2026-12-31T05:00:00.000Z"));
  assert.equal(num, "BILL-20261231-005");
});
