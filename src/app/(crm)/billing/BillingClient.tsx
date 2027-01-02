"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Download,
  FileText,
  MessageCircle,
  Plus,
  Printer,
  Receipt,
  Trash2,
} from "lucide-react";
import { Modal } from "@/components/Modal";
import { celebrate } from "@/lib/celebrate";
import {
  calculateInvoiceTotals,
  formatBillingWhatsAppUrl,
  type BillingCompanyInfo,
  type BillingInvoice,
  type BillingLineItem,
} from "@/lib/billing";

interface ClientOption {
  id: string;
  name: string;
  phone: string;
  email: string;
}

function formatInr(amount: number) {
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function formatBillDate(iso: string) {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function downloadBillAsPdf(bill: BillingInvoice) {
  const win = window.open("", "_blank", "width=820,height=920");
  if (!win) {
    window.print();
    return;
  }
  const escapeHtml = (str: string) =>
    str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const rowsHtml = bill.items
    .map(
      (item, idx) => `
      <tr>
        <td style="padding:10px;border-bottom:1px solid #e2e8f0;">${idx + 1}. ${escapeHtml(item.service)}</td>
        <td style="padding:10px;border-bottom:1px solid #e2e8f0;text-align:center;">${item.qty}</td>
        <td style="padding:10px;border-bottom:1px solid #e2e8f0;text-align:right;">${formatInr(item.amount)}</td>
        <td style="padding:10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;">${formatInr(item.qty * item.amount)}</td>
      </tr>`,
    )
    .join("");

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(bill.invoiceNumber)} - ${escapeHtml(bill.companyName)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 32px; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 16px; margin-bottom: 20px; }
    .company-name { font-size: 22px; font-weight: 800; margin: 0 0 4px; }
    .meta { font-size: 12px; color: #475569; line-height: 1.6; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 13px; }
    th { background: #f8fafc; padding: 10px; text-align: left; border-bottom: 1px solid #cbd5e1; font-size: 12px; text-transform: uppercase; }
    .totals { margin-top: 18px; margin-left: auto; width: 260px; font-size: 13px; }
    .totals div { display: flex; justify-content: space-between; padding: 4px 0; }
    .grand { font-size: 16px; font-weight: 800; border-top: 2px solid #0f172a; margin-top: 6px; padding-top: 8px !important; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="company-name">${escapeHtml(bill.companyName)}</h1>
      <div class="meta">
        ${bill.founderName ? `Founder: ${escapeHtml(bill.founderName)}<br/>` : ""}
        ${bill.companyPhone ? `Phone: ${escapeHtml(bill.companyPhone)}<br/>` : ""}
        ${bill.companyEmail ? `Email: ${escapeHtml(bill.companyEmail)}<br/>` : ""}
        ${bill.companyAddress ? escapeHtml(bill.companyAddress) : ""}
      </div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:18px;font-weight:700;">INVOICE</div>
      <div class="meta">
        <strong>${escapeHtml(bill.invoiceNumber)}</strong><br/>
        Date: ${escapeHtml(formatBillDate(bill.createdAt))}<br/>
        Status: <strong>${escapeHtml(bill.status)}</strong>
      </div>
    </div>
  </div>
  <div class="meta" style="margin-bottom:16px;">
    <strong>Billed To:</strong><br/>
    ${escapeHtml(bill.clientName)}
    ${bill.clientPhone ? ` · ${escapeHtml(bill.clientPhone)}` : ""}
    ${bill.clientEmail ? ` · ${escapeHtml(bill.clientEmail)}` : ""}
  </div>
  <table>
    <thead>
      <tr>
        <th>Service / Description</th>
        <th style="text-align:center;">Qty</th>
        <th style="text-align:right;">Rate</th>
        <th style="text-align:right;">Amount</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="totals">
    <div><span>Subtotal</span><span>${formatInr(bill.subtotal)}</span></div>
    ${bill.taxPercent > 0 ? `<div><span>Tax (${bill.taxPercent}%)</span><span>${formatInr(bill.taxAmount)}</span></div>` : ""}
    <div class="grand"><span>Total</span><span>${formatInr(bill.total)}</span></div>
  </div>
  ${bill.notes ? `<p class="meta" style="margin-top:24px;"><strong>Notes:</strong> ${escapeHtml(bill.notes)}</p>` : ""}
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`);
  win.document.close();
}

export function BillingClient() {
  const [company, setCompany] = useState<BillingCompanyInfo | null>(null);
  const [bills, setBills] = useState<BillingInvoice[]>([]);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [selectedClientId, setSelectedClientId] = useState("");
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [items, setItems] = useState<BillingLineItem[]>([{ service: "", qty: 1, amount: 0 }]);
  const [taxPercent, setTaxPercent] = useState("0");
  const [status, setStatus] = useState<"PAID" | "UNPAID">("PAID");
  const [notes, setNotes] = useState("");
  const [activeBill, setActiveBill] = useState<BillingInvoice | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/billing", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to load billing data.");
      setCompany(json.company ?? null);
      setBills(Array.isArray(json.bills) ? json.bills : []);
      setClients(Array.isArray(json.clients) ? json.clients : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load billing data.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  function handleSelectClient(id: string) {
    setSelectedClientId(id);
    const match = clients.find((c) => c.id === id);
    if (match) {
      setClientName(match.name);
      setClientPhone(match.phone);
      setClientEmail(match.email);
    }
  }

  function updateItem(index: number, patch: Partial<BillingLineItem>) {
    setItems((prev) => prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  }

  async function generateBill(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientName,
          clientPhone,
          clientEmail,
          items: items.map((item) => ({
            service: item.service,
            qty: Math.max(1, Number(item.qty) || 1),
            amount: Math.max(0, Number(item.amount) || 0),
          })),
          taxPercent: Math.max(0, Math.min(100, Number(taxPercent) || 0)),
          notes,
          status,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to generate bill.");
      const created = json.bill as BillingInvoice;
      if (created.status === "PAID") celebrate("paid");
      setBills((prev) => [created, ...prev]);
      setActiveBill(created);
      setNotice(`Bill ${created.invoiceNumber} generated.`);
      setClientName("");
      setClientPhone("");
      setClientEmail("");
      setSelectedClientId("");
      setItems([{ service: "", qty: 1, amount: 0 }]);
      setNotes("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to generate bill.");
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus(bill: BillingInvoice) {
    const nextStatus = bill.status === "PAID" ? "UNPAID" : "PAID";
    try {
      const res = await fetch("/api/billing", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: bill.id, status: nextStatus }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Unable to update bill status.");
      if (nextStatus === "PAID") celebrate("paid");
      if (Array.isArray(json.bills)) setBills(json.bills);
      if (activeBill?.id === bill.id) setActiveBill({ ...bill, status: nextStatus });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update bill status.");
    }
  }

  const totals = calculateInvoiceTotals(items, Number(taxPercent) || 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Receipt className="h-6 w-6 text-indigo-600" />
            Billing &amp; Invoices
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Generate client bills with company details, print, download as PDF, or share directly on WhatsApp.
          </p>
        </div>
      </header>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{notice}</p>}

      <form onSubmit={generateBill} className="space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        {company && (
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Company Header on Invoice</p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">{company.name}</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              {[
                company.founderName && `Founder: ${company.founderName}`,
                company.phone && `Phone: ${company.phone}`,
                company.email && `Email: ${company.email}`,
                company.address,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-4">
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Pick Client (optional)
            <select
              value={selectedClientId}
              onChange={(e) => handleSelectClient(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900"
            >
              <option value="">Manual entry</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Client Name *
            <input
              type="text"
              required
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Client or company name"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Client Phone (for WhatsApp)
            <input
              type="text"
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder="e.g. 9876543210"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Client Email
            <input
              type="email"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              placeholder="client@example.com"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-900"
            />
          </label>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">Services &amp; Amounts</span>
            <button
              type="button"
              onClick={() => setItems((prev) => [...prev, { service: "", qty: 1, amount: 0 }])}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Service
            </button>
          </div>

          {items.map((item, idx) => (
            <div key={idx} className="grid gap-2 sm:grid-cols-12">
              <input
                type="text"
                required
                placeholder="Service / description *"
                value={item.service}
                onChange={(e) => updateItem(idx, { service: e.target.value })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm sm:col-span-6"
              />
              <input
                type="number"
                min={1}
                required
                placeholder="Qty"
                value={item.qty}
                onChange={(e) => updateItem(idx, { qty: Math.max(1, Number(e.target.value) || 1) })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm sm:col-span-2"
              />
              <input
                type="number"
                min={0}
                step="any"
                required
                placeholder="Amount (₹)"
                value={item.amount}
                onChange={(e) => updateItem(idx, { amount: Math.max(0, Number(e.target.value) || 0) })}
                className="rounded-xl border border-slate-200 px-3 py-2 text-sm sm:col-span-3"
              />
              <button
                type="button"
                disabled={items.length === 1}
                onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                aria-label="Remove service row"
                className="inline-flex items-center justify-center rounded-xl border border-rose-200 px-3 py-2 text-rose-600 hover:bg-rose-50 disabled:opacity-40 sm:col-span-1"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Tax / GST (%)
            <input
              type="number"
              min={0}
              max={100}
              step="any"
              value={taxPercent}
              onChange={(e) => setTaxPercent(e.target.value)}
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700">
            Payment Status
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value === "UNPAID" ? "UNPAID" : "PAID")}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <option value="PAID">Paid</option>
              <option value="UNPAID">Unpaid</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-semibold text-slate-700 sm:col-span-2">
            Notes (optional)
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Payment terms or remarks…"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="text-sm text-slate-600">
            Subtotal: <strong className="text-slate-900">{formatInr(totals.subtotal)}</strong>
            {totals.taxAmount > 0 && (
              <> · Tax: <strong className="text-slate-900">{formatInr(totals.taxAmount)}</strong></>
            )}
            {" · "}Total: <strong className="text-lg text-indigo-700">{formatInr(totals.total)}</strong>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? "Generating…" : "Generate Bill"}
          </button>
        </div>
      </form>

      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <h2 className="text-lg font-bold text-slate-900">Generated Bills</h2>
        {loading ? (
          <p className="py-6 text-center text-sm text-slate-400">Loading bills…</p>
        ) : bills.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">No bills generated yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100">
            {bills.map((bill) => (
              <li key={bill.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-indigo-700">{bill.invoiceNumber}</span>
                    <span className="text-sm font-semibold text-slate-900">{bill.clientName}</span>
                    <button
                      type="button"
                      onClick={() => void toggleStatus(bill)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        bill.status === "PAID"
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {bill.status}
                    </button>
                  </div>
                  <p className="text-xs text-slate-500">
                    {bill.items.map((i) => i.service).join(", ")} · {formatBillDate(bill.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="mr-2 text-base font-bold text-slate-900">{formatInr(bill.total)}</span>
                  <button
                    type="button"
                    onClick={() => setActiveBill(bill)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileText className="h-3.5 w-3.5" /> View
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadBillAsPdf(bill)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" /> PDF
                  </button>
                  <a
                    href={formatBillingWhatsAppUrl(bill)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                  </a>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal
        open={Boolean(activeBill)}
        onClose={() => setActiveBill(null)}
        title={activeBill ? `Invoice ${activeBill.invoiceNumber}` : "Invoice"}
        maxWidth="2xl"
      >
        {activeBill && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{activeBill.companyName}</h3>
                {activeBill.founderName && <p className="text-xs text-slate-600">Founder: {activeBill.founderName}</p>}
                {activeBill.companyPhone && <p className="text-xs text-slate-600">Phone: {activeBill.companyPhone}</p>}
                {activeBill.companyEmail && <p className="text-xs text-slate-600">Email: {activeBill.companyEmail}</p>}
                {activeBill.companyAddress && <p className="text-xs text-slate-500">{activeBill.companyAddress}</p>}
              </div>
              <div className="text-right text-xs">
                <p className="font-mono font-bold text-slate-900">{activeBill.invoiceNumber}</p>
                <p className="text-slate-500">{formatBillDate(activeBill.createdAt)}</p>
                <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${activeBill.status === "PAID" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                  {activeBill.status}
                </span>
              </div>
            </div>

            <div className="text-xs">
              <p className="font-semibold text-slate-500">BILLED TO</p>
              <p className="mt-0.5 font-semibold text-slate-900">{activeBill.clientName}</p>
              {(activeBill.clientPhone || activeBill.clientEmail) && (
                <p className="text-slate-600">
                  {[activeBill.clientPhone, activeBill.clientEmail].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="p-2.5 font-semibold">Service</th>
                    <th className="p-2.5 text-center font-semibold">Qty</th>
                    <th className="p-2.5 text-right font-semibold">Rate</th>
                    <th className="p-2.5 text-right font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeBill.items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="p-2.5 font-medium text-slate-900">{item.service}</td>
                      <td className="p-2.5 text-center text-slate-600">{item.qty}</td>
                      <td className="p-2.5 text-right text-slate-600">{formatInr(item.amount)}</td>
                      <td className="p-2.5 text-right font-semibold text-slate-900">{formatInr(item.qty * item.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col items-end gap-1 text-xs">
              <div>Subtotal: <strong>{formatInr(activeBill.subtotal)}</strong></div>
              {activeBill.taxPercent > 0 && (
                <div>Tax ({activeBill.taxPercent}%): <strong>{formatInr(activeBill.taxAmount)}</strong></div>
              )}
              <div className="text-base font-bold text-indigo-700">Total: {formatInr(activeBill.total)}</div>
            </div>

            {activeBill.notes && (
              <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                <strong>Notes:</strong> {activeBill.notes}
              </p>
            )}

            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" /> Print
              </button>
              <button
                type="button"
                onClick={() => downloadBillAsPdf(activeBill)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Download className="h-3.5 w-3.5" /> Download PDF
              </button>
              <a
                href={formatBillingWhatsAppUrl(activeBill)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <MessageCircle className="h-3.5 w-3.5" /> Share on WhatsApp
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
