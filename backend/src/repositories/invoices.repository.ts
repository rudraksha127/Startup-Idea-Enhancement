import { HttpError } from "../common/http-error.js";
import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, insertSql, newId, setClause, toColumns } from "../infrastructure/persistence/sql/rows.js";
import { InvoiceRecord } from "../infrastructure/persistence/zoho-catalyst/catalyst.types.js";

const INSERTABLE = [
  "invoiceId", "organizationId", "clientId", "clientName", "projectTitle", "invoiceNumber", "paymentMethod",
  "stripeInvoiceId", "amount", "currency", "status", "dueDate", "paidAt",
] as const;
const UPDATABLE = INSERTABLE.filter((k) => k !== "invoiceId" && k !== "organizationId");

const map = (r: Record<string, unknown>) => fromRow<InvoiceRecord>(r);

export class InvoicesRepository {
  static async findByOrg(orgId: string, q?: SqlExecutor): Promise<InvoiceRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.invoices where organization_id = $1 order by created_at desc", [orgId]);
    return rows.map(map);
  }

  /** Tenant-scoped lookup by invoice id or human invoice number. */
  static async findById(invoiceId: string, orgId: string, q?: SqlExecutor): Promise<InvoiceRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      `select * from public.invoices
       where organization_id = $2 and (invoice_id = $1 or invoice_number = $1)
       order by (invoice_id = $1) desc limit 1`,
      [invoiceId, orgId]
    );
    return rows[0] ? map(rows[0]) : null;
  }

  /**
   * Global lookup by Stripe id (unique across the table). Only for the signature-verified Stripe
   * webhook, which then checks the organization in the event metadata.
   */
  static async findByStripeId(stripeInvoiceId: string, q?: SqlExecutor): Promise<InvoiceRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.invoices where stripe_invoice_id = $1", [stripeInvoiceId]);
    return rows[0] ? map(rows[0]) : null;
  }

  static async create(data: Omit<InvoiceRecord, "ROWID" | "createdAt">, q?: SqlExecutor): Promise<InvoiceRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns({ ...data, invoiceId: data.invoiceId || newId("inv") }, INSERTABLE);
    const { rows } = await db.query(insertSql("invoices", cols), vals);
    return map(rows[0]);
  }

  static async update(invoiceId: string, orgId: string, data: Partial<InvoiceRecord>, q?: SqlExecutor): Promise<InvoiceRecord> {
    const db = q ?? (await getDb());
    const { cols, vals } = toColumns(data, UPDATABLE);
    if (cols.length === 0) {
      const existing = await this.findById(invoiceId, orgId, db);
      if (!existing) throw new HttpError(404, "Invoices record not found", "NOT_FOUND");
      return existing;
    }
    const { rows } = await db.query(
      `update public.invoices set ${setClause(cols, 3)} where invoice_id = $1 and organization_id = $2 returning *`,
      [invoiceId, orgId, ...vals]
    );
    if (!rows[0]) throw new HttpError(404, "Invoices record not found", "NOT_FOUND");
    return map(rows[0]);
  }
}
