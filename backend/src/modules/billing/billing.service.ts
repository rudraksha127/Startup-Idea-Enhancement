import { HttpError } from "../../common/http-error.js";
import { verifyTimestampedSignature } from "../../common/webhook-signature.js";
import { InvoicesRepository } from "../../repositories/invoices.repository.js";
import { getDb } from "../../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../../infrastructure/persistence/sql/executor.js";
import { InvoiceRecord } from "../../infrastructure/persistence/records.js";
import { ClientsRepository } from "../../repositories/clients.repository.js";
import { newId } from "../../infrastructure/persistence/sql/rows.js";
import {
  createInvoiceSchema,
  updateInvoiceStatusSchema,
  INVOICE_TRANSITIONS,
} from "../../validators/business.validator.js";

export class BillingService {
  static async listInvoices(orgId: string, status?: string): Promise<InvoiceRecord[]> {
    // No seeded or placeholder invoices: a new organization simply has none.
    const all = await InvoicesRepository.findByOrg(orgId);
    if (!status || status === "All") {
      return all;
    }
    return all.filter((inv) => inv.status.toLowerCase() === status.toLowerCase());
  }

  /**
   * Creates an invoice for an existing client of this organization. Invoice numbers are
   * sequential per organization and year (INV-2026-0001), allocated under a row lock on the
   * organization so two concurrent creates cannot take the same number.
   */
  static async createInvoice(orgId: string, data: unknown): Promise<InvoiceRecord> {
    const input = createInvoiceSchema.parse(data ?? {});
    const db = await getDb();
    return db.tx(async (t) => {
      const org = await t.query("select org_id from public.organizations where org_id = $1 for update", [orgId]);
      if (org.rowCount === 0) throw new HttpError(404, "Organization not found", "ORG_NOT_FOUND");
      const client = await ClientsRepository.findById(input.clientId, orgId, t);
      if (!client) throw new HttpError(404, "Client not found", "CLIENT_NOT_FOUND");

      const year = new Date().getUTCFullYear();
      const prefix = `INV-${year}-`;
      const { rows } = await t.query<{ n: number }>(
        `select coalesce(max(substring(invoice_number from '^INV-[0-9]{4}-([0-9]+)$')::int), 0)::int as n
         from public.invoices where organization_id = $1 and invoice_number like $2`,
        [orgId, `${prefix}%`]
      );
      const invoiceNumber = `${prefix}${String((rows[0]?.n ?? 0) + 1).padStart(4, "0")}`;

      return InvoicesRepository.create(
        {
          invoiceId: newId("inv"),
          organizationId: orgId,
          clientId: client.clientId,
          clientName: client.name,
          projectTitle: input.projectTitle,
          invoiceNumber,
          amount: input.amount,
          currency: input.currency,
          status: input.status,
          dueDate: input.dueDate,
          paymentMethod: input.paymentMethod,
        },
        t
      );
    });
  }

  /** Moves an invoice along INVOICE_TRANSITIONS. Marking Paid records when (a manual record of money received). */
  static async updateInvoiceStatus(id: string, orgId: string, body: unknown): Promise<InvoiceRecord | null> {
    const { status } = updateInvoiceStatusSchema.parse(body ?? {});
    const invoice = await InvoicesRepository.findById(id, orgId);
    if (!invoice) return null;
    if (invoice.status === status) return invoice;
    if (!INVOICE_TRANSITIONS[invoice.status].includes(status)) {
      throw new HttpError(422, `An invoice cannot move from ${invoice.status} to ${status}`, "INVALID_TRANSITION", {
        allowed: INVOICE_TRANSITIONS[invoice.status],
      });
    }
    return InvoicesRepository.update(invoice.invoiceId, orgId, {
      status,
      ...(status === "Paid" ? { paidAt: new Date().toISOString() } : {}),
    });
  }

  static async getBillingMetrics(orgId: string) {
    const invoices = await this.listInvoices(orgId);
    let totalBilled = 0;
    let totalPaid = 0;
    let totalPending = 0;
    let totalOverdue = 0;

    for (const inv of invoices) {
      totalBilled += inv.amount || 0;
      if (inv.status === "Paid") totalPaid += inv.amount || 0;
      else if (inv.status === "Pending") totalPending += inv.amount || 0;
      else if (inv.status === "Overdue") totalOverdue += inv.amount || 0;
    }

    return {
      totalBilled,
      totalPaid,
      totalPending,
      totalOverdue,
      currency: "INR",
      invoiceCount: invoices.length,
    };
  }

  /**
   * Online payment links are not implemented: there is no Stripe Checkout integration yet, and
   * taking payments needs the founder's explicit go-ahead. Say so instead of returning a fake URL.
   */
  static async createCheckoutSession(orgId: string, invoiceId: string): Promise<never> {
    const invoice = await InvoicesRepository.findById(invoiceId, orgId);
    if (!invoice) throw new HttpError(404, "Invoice not found", "NOT_FOUND");
    throw new HttpError(
      501,
      "Online payment links are not available yet. Record payments received by marking the invoice Paid.",
      "PAYMENTS_NOT_AVAILABLE"
    );
  }

  /**
   * Resolves the invoice a verified Stripe event refers to. When the event carries
   * `metadata.organizationId`, the lookup is scoped to that tenant, so a signed event for
   * one organisation can never change another organisation's invoice.
   */
  private static async findWebhookInvoice(
    invoiceRef: string,
    payloadObj: Record<string, any>,
    t: SqlExecutor
  ): Promise<InvoiceRecord | null> {
    const orgId: string | undefined = payloadObj.metadata?.organizationId || undefined;
    const inv =
      (orgId ? await InvoicesRepository.findById(invoiceRef, orgId, t) : null) ||
      (await InvoicesRepository.findByStripeId(invoiceRef, t));
    if (inv && orgId && inv.organizationId !== orgId) return null;
    return inv;
  }

  /**
   * Verifies a Stripe signature header over the RAW request body. Fails closed:
   * there is no "accept when unconfigured" mode (SECURITY_ASSESSMENT S1).
   */
  static verifyWebhookSignature(payloadRaw: string, signatureHeader?: string): boolean {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) return false;
    return verifyTimestampedSignature(payloadRaw, signatureHeader, webhookSecret);
  }

  /**
   * Processes Stripe billing webhook events from the raw request body.
   * Order: secret configured (503) → signature valid (400) → JSON valid (400) → idempotency → state change.
   */
  static async handleWebhookEvent(rawBody: string, signature?: string) {
    if (!process.env.STRIPE_WEBHOOK_SECRET) {
      throw new HttpError(503, "Billing webhook secret is not configured", "WEBHOOK_NOT_CONFIGURED");
    }
    if (!this.verifyWebhookSignature(rawBody, signature)) {
      throw new HttpError(400, "Invalid webhook signature", "WEBHOOK_SIGNATURE_INVALID");
    }

    let event: { id: string; type: string; data?: { object?: Record<string, any> } };
    try {
      event = JSON.parse(rawBody);
    } catch {
      throw new HttpError(400, "Invalid webhook payload: body is not JSON", "WEBHOOK_PAYLOAD_INVALID");
    }
    if (!event || typeof event.type !== "string" || typeof event.id !== "string") {
      throw new HttpError(400, "Invalid webhook payload: missing event id or type", "WEBHOOK_PAYLOAD_INVALID");
    }

    // Idempotency: record the event and apply it in ONE transaction. A redelivery finds the
    // record and is skipped (across restarts and instances); a failure rolls both back so the
    // provider's retry is processed.
    const db = await getDb();
    return db.tx(async (t) => {
      const claimed = await t.query(
        `insert into public.processed_webhook_events (provider, event_id, event_type) values ('stripe', $1, $2)
         on conflict (provider, event_id) do nothing returning event_id`,
        [event.id, event.type]
      );
      if (claimed.rowCount === 0) {
        return {
          success: true,
          received: true,
          duplicate: true,
          action: "DUPLICATE_IGNORED",
          eventId: event.id,
          status: "DUPLICATE_IGNORED",
          message: `Event ${event.id} already processed. Skipping.`,
        };
      }

      const payloadObj = event.data?.object || {};
      const invoiceRef = payloadObj.client_reference_id || payloadObj.metadata?.invoiceId || payloadObj.invoice_id || payloadObj.id;
      let invoiceUpdated = false;
      let newStatus = "";
      let action = "ACKNOWLEDGED";

      switch (event.type) {
        case "checkout.session.completed":
        case "invoice.paid":
        case "invoice.payment_succeeded": {
          newStatus = "Paid";
          action = "INVOICE_PAID";
          if (invoiceRef) {
            const inv = await this.findWebhookInvoice(invoiceRef, payloadObj, t);
            if (inv) {
              await InvoicesRepository.update(inv.invoiceId, inv.organizationId, {
                status: "Paid",
                paidAt: new Date().toISOString(),
                paymentMethod: "Stripe Webhook",
                stripeInvoiceId: payloadObj.id || invoiceRef,
              }, t);
              invoiceUpdated = true;
            }
          }
          break;
        }

        case "invoice.payment_failed": {
          newStatus = "Overdue";
          action = "PAYMENT_FAILED_LOGGED";
          if (invoiceRef) {
            const inv = await this.findWebhookInvoice(invoiceRef, payloadObj, t);
            if (inv) {
              await InvoicesRepository.update(inv.invoiceId, inv.organizationId, {
                status: "Overdue",
              }, t);
              invoiceUpdated = true;
            }
          }
          break;
        }

        case "charge.refunded": {
          newStatus = "Cancelled";
          action = "PAYMENT_REFUNDED";
          if (invoiceRef) {
            const inv = await this.findWebhookInvoice(invoiceRef, payloadObj, t);
            if (inv) {
              await InvoicesRepository.update(inv.invoiceId, inv.organizationId, {
                status: "Cancelled",
              }, t);
              invoiceUpdated = true;
            }
          }
          break;
        }

        default:
          newStatus = "Acknowledged";
          action = "ACKNOWLEDGED";
      }

      return {
        success: true,
        received: true,
        action,
        eventId: event.id,
        eventType: event.type,
        newStatus,
        invoiceUpdated,
        processedAt: new Date().toISOString(),
      };
    });
  }
}
