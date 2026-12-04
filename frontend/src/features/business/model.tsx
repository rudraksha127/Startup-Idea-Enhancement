/** Client, project and invoice records as the Express API returns them. */
export { apiError, formatDate } from "@/features/leads/lead-model";

export const CLIENT_STATUSES = ["Onboarding", "Active", "Completed", "Archived"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export interface Client {
  clientId: string;
  name: string;
  domain?: string;
  type?: string;
  location?: string;
  phone?: string;
  email?: string;
  contactPerson?: string;
  status: ClientStatus;
  totalValue: number;
  projectsCount: number;
  createdAt: string;
  updatedAt: string;
}

export const PROJECT_STATUSES = ["Active", "On Hold", "Completed", "Cancelled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export interface Project {
  projectId: string;
  clientId: string;
  clientName?: string;
  name: string;
  subtitle?: string;
  type: string;
  status: ProjectStatus;
  budget: number;
  amountPaid: number;
  amountDue: number;
  progress: number;
  deadline?: string;
  createdAt: string;
}

export const INVOICE_STATUSES = ["Draft", "Pending", "Paid", "Overdue", "Cancelled"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** Mirrors the API's INVOICE_TRANSITIONS; the API is the authority and rejects anything else. */
export const INVOICE_NEXT: Record<InvoiceStatus, InvoiceStatus[]> = {
  Draft: ["Pending", "Cancelled"],
  Pending: ["Paid", "Overdue", "Cancelled"],
  Overdue: ["Paid", "Cancelled"],
  Paid: [],
  Cancelled: [],
};

export interface Invoice {
  invoiceId: string;
  clientId: string;
  clientName?: string;
  projectTitle?: string;
  invoiceNumber?: string;
  paymentMethod?: string;
  amount: number;
  currency: string;
  status: InvoiceStatus;
  dueDate?: string;
  paidAt?: string;
  createdAt: string;
}

export function money(amount: number, currency = "INR"): string {
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount || 0);
  } catch {
    return `${currency} ${Math.round(amount || 0).toLocaleString("en-IN")}`;
  }
}

export const STATUS_STYLE: Record<string, string> = {
  Onboarding: "bg-amber-50 text-amber-800 border-amber-200",
  Active: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Completed: "bg-blue-50 text-blue-700 border-blue-200",
  Archived: "bg-gray-100 text-gray-600 border-gray-200",
  "On Hold": "bg-amber-50 text-amber-800 border-amber-200",
  Cancelled: "bg-gray-100 text-gray-600 border-gray-200",
  Draft: "bg-gray-100 text-gray-700 border-gray-200",
  Pending: "bg-sky-50 text-sky-700 border-sky-200",
  Paid: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Overdue: "bg-red-50 text-red-700 border-red-200",
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-bold whitespace-nowrap ${STATUS_STYLE[status] ?? STATUS_STYLE.Draft}`}>
      {status}
    </span>
  );
}

/** Small shared UI bits so the three pages look and behave alike. */
export const inputClass =
  "w-full h-9 px-3 rounded-lg border border-gray-300 bg-white text-xs text-[#101413] focus:outline-none focus:ring-2 focus:ring-[#0da66c]/40 focus:border-[#0da66c]";
export const labelClass = "block text-[11px] font-semibold text-gray-600 mb-1";
export const primaryButton =
  "h-8 px-3.5 rounded-lg bg-[#101513] hover:bg-[#1a2c27] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed";
export const secondaryButton =
  "h-8 px-3 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-xs font-semibold text-gray-700 inline-flex items-center gap-1.5 disabled:opacity-50";

/** Strips empty strings so optional fields are omitted rather than stored blank. */
export function compact<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== "" && v !== undefined && v !== null)) as Partial<T>;
}

/** Error text from an already-parsed API error body (validation message first, then error). */
export function bodyError(data: unknown, fallback: string): string {
  const d = (data ?? {}) as { error?: unknown; message?: unknown };
  if (d.error === "Validation failed" && typeof d.message === "string") return d.message;
  if (typeof d.message === "string" && d.message && typeof d.error === "string" && d.error === "Forbidden") return d.message;
  if (typeof d.error === "string" && d.error) return d.error;
  return fallback;
}
