import { z } from "zod";

/**
 * Create schemas for clients, projects and invoices. Only what the user supplied is stored:
 * no placeholder phone numbers, emails, cities, budgets or client ids.
 */
const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));
const money = z.coerce.number().nonnegative().max(1e10);
const date = z.string().datetime({ offset: true }).or(z.string().date());

export const createClientSchema = z
  .object({
    name: text(200).min(1, "Client name is required"),
    domain: optionalText(253),
    type: optionalText(100),
    location: optionalText(200),
    phone: optionalText(40),
    email: z
      .string()
      .trim()
      .max(254)
      .optional()
      .transform((v) => (v ? v : undefined))
      .pipe(z.string().email().optional()),
    contactPerson: optionalText(120),
    status: z.enum(["Active", "Onboarding"]).default("Onboarding"),
    totalValue: money.default(0),
  })
  .strip();

export const createProjectSchema = z
  .object({
    clientId: text(80).min(1, "A client is required"),
    name: text(200).min(1, "Project name is required"),
    subtitle: optionalText(300),
    type: optionalText(100),
    budget: money.default(0),
    deadline: date.optional(),
  })
  .strip();

export const INVOICE_STATUSES = ["Draft", "Pending", "Paid", "Overdue", "Cancelled"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const createInvoiceSchema = z
  .object({
    clientId: text(80).min(1, "A client is required"),
    projectTitle: optionalText(200),
    amount: money.refine((n) => n > 0, "Amount must be greater than zero"),
    currency: z.enum(["INR", "USD", "EUR", "GBP"]).default("INR"),
    status: z.enum(["Draft", "Pending"]).default("Draft"),
    dueDate: date.optional(),
    paymentMethod: optionalText(60),
  })
  .strip();

export const updateInvoiceStatusSchema = z.object({ status: z.enum(INVOICE_STATUSES) }).strip();

/** Allowed invoice status moves. Paid and Cancelled are final. */
export const INVOICE_TRANSITIONS: Record<InvoiceStatus, InvoiceStatus[]> = {
  Draft: ["Pending", "Cancelled"],
  Pending: ["Paid", "Overdue", "Cancelled"],
  Overdue: ["Paid", "Cancelled"],
  Paid: [],
  Cancelled: [],
};
