import { HttpError } from "../../common/http-error.js";
import { verifyTimestampedSignature } from "../../common/webhook-signature.js";
import { InvoicesRepository } from "../../repositories/invoices.repository.js";
import { getDb } from "../../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../../infrastructure/persistence/sql/executor.js";
import { InvoiceRecord } from "../../infrastructure/persistence/records.js";

export class BillingService {
  static async listInvoices(orgId: string, status?: string): Promise<InvoiceRecord[]> {
    // No seeded or placeholder invoices: a new organization simply has none.
    const all = await InvoicesRepository.findByOrg(orgId);
    if (!status || status === "All") {
      return all;
    }
    return all.filter((inv) => inv.status.toLowerCase() === status.toLowerCase());
  }

  static async createInvoice(orgId: string, data: {
    clientName: string;
    clientId?: string;
    projectTitle?: string;
    amount: number;
    dueDate?: string;
    currency?: string;
    status?: "Paid" | "Pending" | "Overdue" | "Draft";
    notes?: string;
    lineItems?: any[];
    clientEmail?: string;
    paymentMethod?: string;
  }): Promise<InvoiceRecord> {
    const invoiceNumber = `INV-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`;
    const invoiceId = `inv_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    return InvoicesRepository.create({
      invoiceId,
      organizationId: orgId,
      clientId: data.clientId || `cli_${Date.now()}`,
      clientName: data.clientName,
      projectTitle: data.projectTitle || "Standard Agency Services",
      invoiceNumber,
      amount: data.amount,
      currency: data.currency || "INR",
      status: data.status || "Pending",
      dueDate: data.dueDate || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      paymentMethod: data.paymentMethod || "Bank Transfer",
    });
  }

  static async updateInvoiceStatus(id: string, orgId: string, status: string): Promise<InvoiceRecord | null> {
    const invoice = await InvoicesRepository.findById(id, orgId);
    if (!invoice) return null;

    const normalizedStatus = status as InvoiceRecord["status"];
    const updateData: Partial<InvoiceRecord> = {
      status: normalizedStatus,
      ...(normalizedStatus === "Paid" ? { paidAt: new Date().toISOString() } : {}),
    };

    return InvoicesRepository.update(invoice.invoiceId, orgId, updateData);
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

  static async createCheckoutSession(orgId: string, invoiceId: string) {
    const invoice = await InvoicesRepository.findById(invoiceId, orgId);
    return {
      success: true,
      invoiceId,
      amount: invoice?.amount || 0,
      currency: invoice?.currency || "INR",
      gateway: "Stripe Checkout (API v2024-12)",
      paymentUrl: `https://checkout.agencyos.io/pay/${invoiceId}?sandbox=true`,
      status: "INITIATED",
    };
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
