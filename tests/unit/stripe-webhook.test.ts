// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import { app } from "../../backend/src/app.js";
import { BillingService } from "../../backend/src/modules/billing/billing.service.js";
import { InvoicesRepository } from "../../backend/src/repositories/invoices.repository.js";
import { signTimestamped } from "../../backend/src/common/webhook-signature.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

beforeAll(async () => {
  for (const orgId of ["org_forgery_target", "org_webhook_ok", "org_owner", "org_other"]) {
    await OrganizationsRepository.create({ orgId, name: orgId, slug: orgId, plan: "free", credits: 0 });
  }
});

// Test-only placeholder secret, not a real credential.
const TEST_SECRET = "whsec_test_placeholder_for_unit_tests";
const ENDPOINT = "/api/v1/billing/webhook";

function post(body: unknown, signatureHeader?: string) {
  const raw = JSON.stringify(body);
  const req = request(app).post(ENDPOINT).set("content-type", "application/json");
  if (signatureHeader !== undefined) req.set("stripe-signature", signatureHeader);
  return req.send(raw);
}

function signedPost(body: unknown, nowSeconds?: number) {
  const raw = JSON.stringify(body);
  return post(body, signTimestamped(raw, TEST_SECRET, nowSeconds));
}

describe("Stripe billing webhook (S1: forged events must be rejected)", () => {
  const previous = process.env.STRIPE_WEBHOOK_SECRET;
  beforeEach(() => {
    process.env.STRIPE_WEBHOOK_SECRET = TEST_SECRET;
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
    else process.env.STRIPE_WEBHOOK_SECRET = previous;
  });

  it("rejects an event with a forged signature and leaves the invoice unpaid", async () => {
    const invoice = await BillingService.createInvoice("org_forgery_target", { clientName: "Victim", amount: 1000 });
    const res = await post(
      {
        id: "evt_forged_" + Date.now(),
        type: "checkout.session.completed",
        data: { object: { id: "cs_x", client_reference_id: invoice.invoiceId } },
      },
      "t=1700000000,v1=mock_signature_test"
    );
    expect(res.status).toBe(400);
    const after = await InvoicesRepository.findById(invoice.invoiceId, "org_forgery_target");
    expect(after?.status).toBe("Pending");
  });

  it("rejects an event with no signature header", async () => {
    const res = await post({ id: "evt_nosig_" + Date.now(), type: "invoice.paid", data: { object: {} } });
    expect(res.status).toBe(400);
  });

  it("rejects a correctly signed but stale event (replay window)", async () => {
    const tenMinutesAgo = Math.floor(Date.now() / 1000) - 600;
    const res = await signedPost(
      { id: "evt_stale_" + Date.now(), type: "invoice.paid", data: { object: {} } },
      tenMinutesAgo
    );
    expect(res.status).toBe(400);
  });

  it("refuses to process anything when the secret is not configured (fails closed)", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const res = await post({ id: "evt_nosecret_" + Date.now(), type: "invoice.paid", data: { object: {} } }, "t=1,v1=x");
    expect(res.status).toBe(503);
  });

  it("marks the invoice Paid for a correctly signed checkout.session.completed", async () => {
    const invoice = await BillingService.createInvoice("org_webhook_ok", { clientName: "Webhook Test Client", amount: 1500 });
    const eventId = "evt_test_checkout_" + Date.now();
    const res = await signedPost({
      id: eventId,
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_session_123",
          client_reference_id: invoice.invoiceId,
          metadata: { organizationId: "org_webhook_ok" },
        },
      },
    });

    expect(res.status).toBe(200);
    expect(res.body.eventId).toBe(eventId);
    expect(res.body.action).toBe("INVOICE_PAID");
    expect(res.body.invoiceUpdated).toBe(true);
    const after = await InvoicesRepository.findById(invoice.invoiceId, "org_webhook_ok");
    expect(after?.status).toBe("Paid");
  });

  it("does not let a signed event for one org change another org's invoice", async () => {
    const invoice = await BillingService.createInvoice("org_owner", { clientName: "Owner Client", amount: 900 });
    const res = await signedPost({
      id: "evt_crossorg_" + Date.now(),
      type: "invoice.paid",
      data: { object: { id: "in_x", client_reference_id: invoice.invoiceId, metadata: { organizationId: "org_other" } } },
    });
    expect(res.status).toBe(200);
    expect(res.body.invoiceUpdated).toBe(false);
    const after = await InvoicesRepository.findById(invoice.invoiceId, "org_owner");
    expect(after?.status).toBe("Pending");
  });

  it("ignores duplicate event ids (idempotency)", async () => {
    const event = { id: "evt_dup_" + Date.now(), type: "invoice.paid", data: { object: { id: "in_test_12345" } } };
    const first = await signedPost(event);
    expect(first.status).toBe(200);
    const second = await signedPost(event);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect(second.body.action).toBe("DUPLICATE_IGNORED");
  });

  it("logs payment failures for signed events", async () => {
    const res = await signedPost({
      id: "evt_failed_charge_" + Date.now(),
      type: "invoice.payment_failed",
      data: { object: { id: "in_failed_456" } },
    });
    expect(res.status).toBe(200);
    expect(res.body.action).toBe("PAYMENT_FAILED_LOGGED");
  });
});
