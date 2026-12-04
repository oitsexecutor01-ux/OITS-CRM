import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number | string | null | undefined, currency = "INR") {
  if (amount === null || amount === undefined || amount === "") return "—";
  const num = typeof amount === "string" ? Number(amount) : amount;
  if (Number.isNaN(num)) return "—";
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(num);
}

export function formatDate(date: string | Date | null | undefined) {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

export function formatDateTime(date: string | Date | null | undefined) {
  if (!date) return "—";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export const ENQUIRY_STAGES = [
  { key: "NEW", label: "New", color: "bg-slate-100 text-slate-700 border-slate-200" },
  { key: "PROPOSAL_SENT", label: "Proposal Send", color: "bg-indigo-50 text-indigo-700 border-indigo-200" },
  { key: "QUALIFIED", label: "Qualified", color: "bg-blue-50 text-blue-700 border-blue-200" },
  { key: "QUOTATION", label: "Quotation", color: "bg-purple-50 text-purple-700 border-purple-200" },
  { key: "NEGOTIATION", label: "Negotiation", color: "bg-amber-50 text-amber-700 border-amber-200" },
  { key: "WON", label: "Won", color: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  { key: "REPEAT", label: "Repeat", color: "bg-orange-50 text-orange-700 border-orange-200" },
] as const;

export const LEAD_SOURCES = [
  "Data",
  "Repeat",
  "Website",
  "Referral",
  "LinkedIn",
  "Cold Call",
  "WhatsApp Campaign",
  "Event / Expo",
  "Partner",
  "Other",
] as const;

export const ACTIVITY_TYPES = [
  { key: "CALL", label: "Call" },
  { key: "WHATSAPP", label: "WhatsApp" },
  { key: "EMAIL", label: "Email" },
  { key: "MEETING", label: "Meeting" },
  { key: "NOTE", label: "Note" },
  { key: "STAGE_CHANGE", label: "Stage Change" },
] as const;
