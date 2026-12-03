// @vitest-environment node
import { describe, it, expect, afterEach } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { signTimestamped } from "../../backend/src/common/webhook-signature.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

function makeAuthHeader(orgId: string, userId = "user-a") {
  return `Bearer ${jwt.sign(
    {
      userId,
      email: `${userId}@agencyos.io`,
      name: "Test Founder",
      role: "Founder",
      organizationId: orgId,
    },
    ENV.JWT_SECRET,
    { expiresIn: "1h" }
  )}`;
}

describe("Phase 3: Lead -> Client -> Project -> Billing Conversion & n8n HMAC", () => {
  afterEach(() => {
    delete process.env.N8N_WEBHOOK_SECRET;
  });

  it("converts a qualified lead into a Client and Project while enforcing tenant isolation", { timeout: 20000 }, async () => {
    const orgA = `org_conv_a_${Date.now()}`;
    const orgB = `org_conv_b_${Date.now()}`;
    const authA = makeAuthHeader(orgA, "founder-a");
    const authB = makeAuthHeader(orgB, "founder-b");
    // Tenants must exist: every lead/client/project row references its organization.
    await OrganizationsRepository.create({ orgId: orgA, name: "Org A", slug: orgA, plan: "free", credits: 10 });
    await OrganizationsRepository.create({ orgId: orgB, name: "Org B", slug: orgB, plan: "free", credits: 10 });

    // 1. Create Lead in Org A
    const createRes = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", authA)
      .send({
        businessName: "Sunrise Dental Care",
        category: "Clinic",
        location: "Indore, MP",
      });

    expect(createRes.status).toBe(201);
    const leadId = createRes.body.lead.leadId;
    expect(leadId).toBeDefined();

    // 2. Org B cannot access or convert Org A's lead
    const forbiddenRes = await request(app)
      .post(`/api/v1/leads/${leadId}/convert`)
      .set("Authorization", authB)
      .send({});
    expect(forbiddenRes.status).toBe(404);

    // 3. Audit a lead with no website: nothing is measured, so no audit row is stored, but the
    //    qualification rule still scores the missing website as a strong opportunity.
    const auditRes = await request(app)
      .post(`/api/v1/leads/${leadId}/audit`)
      .set("Authorization", authA)
      .send({});
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.dataMode).toBe("no_website");
    expect(auditRes.body.audit).toBeNull();
    expect(auditRes.body.lead.opportunityScore).toBe(95);

    // 4. A Prospect cannot be converted; Won is reached only via conversion from Meeting onwards.
    const tooEarly = await request(app).post(`/api/v1/leads/${leadId}/convert`).set("Authorization", authA).send({});
    expect(tooEarly.status).toBe(422);
    const wonByPatch = await request(app).patch(`/api/v1/leads/${leadId}`).set("Authorization", authA).send({ stage: "Won" });
    expect(wonByPatch.status).toBe(422);
    const toMeeting = await request(app).patch(`/api/v1/leads/${leadId}`).set("Authorization", authA).send({ stage: "Meeting" });
    expect(toMeeting.status).toBe(200);
    expect(toMeeting.body.lead.allowedNextStages).toContain("Won");

    const convertRes = await request(app)
      .post(`/api/v1/leads/${leadId}/convert`)
      .set("Authorization", authA)
      .send({ dealValue: 45000, projectTitle: "Sunrise Dental Care — Website" });

    expect(convertRes.status).toBe(201);
    expect(convertRes.body.success).toBe(true);
    expect(convertRes.body.lead.stage).toBe("Won");
    expect(convertRes.body.lead.convertedClientId).toBe(convertRes.body.client.clientId);
    expect(convertRes.body.client.name).toBe("Sunrise Dental Care");
    expect(convertRes.body.client.totalValue).toBe(45000);
    expect(convertRes.body.project.name).toContain("Sunrise Dental Care");
    expect(convertRes.body.project.progress).toBe(0);

    // 4b. Converting again is idempotent: same client, nothing new created.
    const again = await request(app).post(`/api/v1/leads/${leadId}/convert`).set("Authorization", authA).send({ dealValue: 1 });
    expect(again.status).toBe(200);
    expect(again.body.alreadyConverted).toBe(true);
    expect(again.body.client.clientId).toBe(convertRes.body.client.clientId);
    const clients = await request(app).get("/api/v1/clients").set("Authorization", authA);
    expect(clients.status).toBe(200);
    expect(clients.body.data.filter((c: { name: string }) => c.name === "Sunrise Dental Care")).toHaveLength(1);

    // 5. Create & verify Invoice for converted client
    const invoiceRes = await request(app)
      .post("/api/v1/billing/invoices")
      .set("Authorization", authA)
      .send({
        clientName: convertRes.body.client.name,
        clientId: convertRes.body.client.clientId,
        projectTitle: convertRes.body.project.name,
        amount: 45000,
        status: "Pending",
      });
    expect(invoiceRes.status).toBe(201);
    expect(invoiceRes.body.invoice.amount).toBe(45000);
  });

  it("enforces timestamped HMAC-SHA256 verification over the raw body on Express n8n webhooks", async () => {
    const secret = "super_secret_n8n_hmac_key_2026";
    process.env.N8N_WEBHOOK_SECRET = secret;
    const orgId = `org_hmac_${Date.now()}`;
    await OrganizationsRepository.create({ orgId, name: orgId, slug: orgId, plan: "free", credits: 1 });
    const raw = JSON.stringify({ organizationId: orgId, leadId: "lead-hmac-1", performanceScore: 61, seoScore: 74 });

    const unauthorized = await request(app)
      .post("/api/v1/n8n/webhook/lead-audit")
      .set("content-type", "application/json")
      .send(raw);
    expect(unauthorized.status).toBe(401);

    const invalidSig = await request(app)
      .post("/api/v1/n8n/webhook/lead-audit")
      .set("content-type", "application/json")
      .set("x-n8n-signature", "sha256=deadbeef")
      .send(raw);
    expect(invalidSig.status).toBe(401);

    const authorized = await request(app)
      .post("/api/v1/n8n/webhook/lead-audit")
      .set("content-type", "application/json")
      .set("x-n8n-signature", signTimestamped(raw, secret))
      .send(raw);

    expect(authorized.status).toBe(200);
    expect(authorized.body.success).toBe(true);
  });
});
