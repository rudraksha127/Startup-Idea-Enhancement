// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { signTimestamped } from "../../backend/src/common/webhook-signature.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { LeadsRepository } from "../../backend/src/repositories/leads.repository.js";

// Test-only placeholder secret.
const SECRET = "n8n_test_placeholder_secret";
const ORG_A = `org_n8n_a_${Date.now()}`;
const ORG_B = `org_n8n_b_${Date.now()}`;

function token(orgId: string) {
  return jwt.sign(
    { userId: "test-user-id", email: "founder@agencyos.io", name: "Test Founder", role: "Founder", organizationId: orgId },
    ENV.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

function signedWebhook(path: string, body: unknown, nowSeconds?: number) {
  const raw = JSON.stringify(body);
  return request(app)
    .post(path)
    .set("content-type", "application/json")
    .set("x-n8n-signature", signTimestamped(raw, SECRET, nowSeconds))
    .send(raw);
}

beforeAll(async () => {
  for (const orgId of [ORG_A, ORG_B]) {
    await OrganizationsRepository.create({ orgId, name: orgId, slug: orgId, plan: "free", credits: 10 });
  }
});

beforeEach(() => {
  process.env.N8N_WEBHOOK_SECRET = SECRET;
});

afterEach(() => {
  delete process.env.N8N_WEBHOOK_SECRET;
  delete process.env.N8N_WEBHOOK_URL;
  vi.unstubAllGlobals();
});

describe("n8n inbound webhooks (S3)", () => {
  it("refuses everything when N8N_WEBHOOK_SECRET is not configured", async () => {
    delete process.env.N8N_WEBHOOK_SECRET;
    const res = await request(app)
      .post("/api/v1/n8n/webhook/lead-audit")
      .send({ organizationId: ORG_A, leadId: "x" });
    expect(res.status).toBe(503);
  });

  it("rejects unsigned, wrongly signed and stale requests", async () => {
    const body = { organizationId: ORG_A, leadId: "x" };
    expect((await request(app).post("/api/v1/n8n/webhook/lead-audit").send(body)).status).toBe(401);
    expect(
      (await request(app).post("/api/v1/n8n/webhook/lead-audit").set("x-n8n-signature", "t=1,v1=deadbeef").send(body)).status
    ).toBe(401);
    const stale = Math.floor(Date.now() / 1000) - 3600;
    expect((await signedWebhook("/api/v1/n8n/webhook/lead-audit", body, stale)).status).toBe(401);
  });

  it("rejects a signature computed over re-serialised JSON instead of the raw bytes", async () => {
    const raw = '{ "organizationId": "' + ORG_A + '",   "leadId": "x" }';
    const reserialised = JSON.stringify(JSON.parse(raw));
    const res = await request(app)
      .post("/api/v1/n8n/webhook/lead-audit")
      .set("content-type", "application/json")
      .set("x-n8n-signature", signTimestamped(reserialised, SECRET))
      .send(raw);
    expect(res.status).toBe(401);
  });

  it("accepts n8n Header Auth with the shared secret", async () => {
    const res = await request(app)
      .post("/api/v1/n8n/webhook/lead-audit")
      .set("x-n8n-secret", SECRET)
      .send({ organizationId: ORG_A, leadId: "missing-lead" });
    expect(res.status).toBe(200);
    expect(res.body.action).toBe("LEAD_NOT_FOUND");
  });

  it("requires an existing organizationId and never falls back to a demo org", async () => {
    expect((await signedWebhook("/api/v1/n8n/webhook/prospect-sync", { prospects: [{ name: "X" }] })).status).toBe(400);
    expect(
      (await signedWebhook("/api/v1/n8n/webhook/prospect-sync", { organizationId: "org_does_not_exist", prospects: [{ name: "X" }] })).status
    ).toBe(404);
  });

  it("cannot update another tenant's lead", async () => {
    const lead = await LeadsRepository.create({
      leadId: `lead_b_${Date.now()}`,
      organizationId: ORG_B,
      businessName: "Org B Bakery",
      category: "Bakery",
      qualificationStatus: "New",
      source: "test",
    });
    const res = await signedWebhook("/api/v1/n8n/webhook/lead-audit", {
      organizationId: ORG_A,
      leadId: lead.leadId,
      opportunityScore: 99,
    });
    expect(res.status).toBe(200);
    expect(res.body.action).toBe("LEAD_NOT_FOUND");
    const after = await LeadsRepository.findById(lead.leadId, ORG_B);
    expect(after?.opportunityScore).toBeUndefined();
  });

  it("stores only supplied audit values (no invented scores or technologies)", async () => {
    const lead = await LeadsRepository.create({
      leadId: `lead_a_${Date.now()}`,
      organizationId: ORG_A,
      businessName: "Org A Dental",
      category: "Dental",
      qualificationStatus: "New",
      source: "test",
    });
    const res = await signedWebhook("/api/v1/n8n/webhook/lead-audit", {
      organizationId: ORG_A,
      leadId: lead.leadId,
      performanceScore: 42,
      issuesFound: ["TTFB > 3.5s"],
    });
    expect(res.status).toBe(200);
    expect(res.body.opportunityScore).toBe(58);
    expect(res.body.auditStored).toBe(false);
    expect(await LeadsRepository.getAudit(lead.leadId, ORG_A)).toBeNull();
  });

  it("ingests prospects without inventing contact data and skips duplicates", async () => {
    const res = await signedWebhook("/api/v1/n8n/webhook/prospect-sync", {
      organizationId: ORG_A,
      prospects: [
        { name: "Sharma Dental Clinic", category: "Dental Care", city: "New Delhi" },
        { name: "Sharma Dental Clinic" },
        { category: "no name" },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.synced).toBe(1);
    expect(res.body.duplicateCount).toBe(1);
    expect(res.body.invalidCount).toBe(1);
    const lead = await LeadsRepository.findByName("Sharma Dental Clinic", ORG_A);
    expect(lead?.phone).toBeUndefined();
    expect(lead?.website).toBeUndefined();
    expect(lead?.rating).toBeUndefined();
    expect(lead?.opportunityScore).toBeUndefined();
  });
});

describe("n8n outbound trigger (S4)", () => {
  it("rejects workflow names outside the whitelist", async () => {
    for (const name of ["../admin", "lead-audit%2F..%2Fx", "not-a-workflow"]) {
      const res = await request(app)
        .post(`/api/v1/n8n/trigger/${name}`)
        .set("Authorization", `Bearer ${token(ORG_A)}`)
        .send({});
      expect([400, 404]).toContain(res.status);
    }
  });

  it("reports NOT_CONFIGURED honestly instead of a fake dispatch", async () => {
    const res = await request(app)
      .post("/api/v1/n8n/trigger/website-audit")
      .set("Authorization", `Bearer ${token(ORG_A)}`)
      .send({ leadId: "l1" });
    expect(res.status).toBe(503);
    expect(res.body.dispatched).toBe(false);
  });

  it("signs the dispatch and includes the caller's organization", async () => {
    process.env.N8N_WEBHOOK_URL = "https://n8n.test/webhook";
    const fetchSpy = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const res = await request(app)
      .post("/api/v1/n8n/trigger/website-audit")
      .set("Authorization", `Bearer ${token(ORG_A)}`)
      .send({ leadId: "l1" });
    expect(res.status).toBe(200);
    expect(res.body.dispatched).toBe(true);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://n8n.test/webhook/website-audit");
    expect(JSON.parse(init.body).organizationId).toBe(ORG_A);
    expect(init.headers["X-AgencyOS-Signature"]).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
  });

  it("reports the status endpoint to authenticated users", async () => {
    const res = await request(app).get("/api/v1/n8n/status").set("Authorization", `Bearer ${token(ORG_A)}`);
    expect(res.status).toBe(200);
    expect(res.body.engine).toBe("n8n Workflow Automation");
  });
});
