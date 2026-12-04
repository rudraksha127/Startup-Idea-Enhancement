import { describe, it, expect } from "vitest";
import request from "supertest";
import { app } from "../../backend/src/app.js";
import { IntegrationsService } from "../../backend/src/modules/integrations/integrations.service.js";
import { ENV } from "../../backend/src/config/env.js";
import jwt from "jsonwebtoken";

describe("Integrations, Lead Audit & Outreach Capabilities", () => {
  const token = jwt.sign(
    {
      userId: "test-user-id",
      email: "founder@agencyos.io",
      name: "Test Founder",
      role: "Founder",
      organizationId: "507f191e810c19729de860ea",
    },
    ENV.JWT_SECRET,
    { expiresIn: "1h" }
  );

  const STATUSES = ["CONNECTED", "CONFIGURED", "NOT_CONFIGURED", "FAILED", "NOT_USED"];

  it("lists every provider with an honest status and checks only the database live", async () => {
    const saved = { maps: process.env.GOOGLE_MAPS_SERVER_KEY, stripe: process.env.STRIPE_WEBHOOK_SECRET, n8n: process.env.N8N_WEBHOOK_SECRET };
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.N8N_WEBHOOK_SECRET;
    try {
      const results = await IntegrationsService.listIntegrations();
      const byId = Object.fromEntries(results.map((r) => [r.id, r]));
      expect(Object.keys(byId)).toEqual(
        expect.arrayContaining(["database", "gemini", "openai", "google_places", "stripe_webhook", "n8n", "email"])
      );
      results.forEach((r) => {
        expect(STATUSES).toContain(r.status);
        expect(typeof r.message).toBe("string");
      });
      expect(byId.database.status).toBe("CONNECTED");
      // Unconfigured providers are never reported as connected.
      expect(byId.google_places.status).toBe("NOT_CONFIGURED");
      expect(byId.stripe_webhook.status).toBe("NOT_CONFIGURED");
      expect(byId.n8n.status).toBe("NOT_CONFIGURED");
      expect(byId.email.status).toBe("NOT_USED");
      // Names of variables only, never values.
      expect(JSON.stringify(results)).not.toMatch(/sk-|AIza|whsec_/);
    } finally {
      if (saved.maps !== undefined) process.env.GOOGLE_MAPS_SERVER_KEY = saved.maps;
      if (saved.stripe !== undefined) process.env.STRIPE_WEBHOOK_SECRET = saved.stripe;
      if (saved.n8n !== undefined) process.env.N8N_WEBHOOK_SECRET = saved.n8n;
    }
  });

  it("GET /api/v1/integrations returns the provider inventory", async () => {
    const res = await request(app).get("/api/v1/integrations").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.integrations.length).toBeGreaterThanOrEqual(7);
  });

  it("GET /api/v1/integrations/diagnostics lists only webhooks that exist, and itemised compliance facts", async () => {
    const res = await request(app).get("/api/v1/integrations/diagnostics").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    const paths = res.body.data.webhooks.map((w: { path: string }) => w.path);
    expect(paths).toEqual([
      "/api/v1/billing/webhook",
      "/api/v1/n8n/webhook/lead-audit",
      "/api/v1/n8n/webhook/prospect-sync",
      "/api/v1/n8n/webhook/discovery-tick",
    ]);
    const facts = Object.fromEntries(res.body.data.compliance.map((f: { id: string; inPlace: boolean }) => [f.id, f.inPlace]));
    expect(facts.no_maps_scraping).toBe(true);
    // Still no send path; the opt-out list exists since Inc 3.8.
    expect(facts.no_outbound_sending).toBe(true);
    expect(facts.suppression_list).toBe(true);
  });

  it("does not pretend to send test webhooks", async () => {
    const res = await request(app)
      .post("/api/v1/integrations/webhooks/test")
      .set("Authorization", `Bearer ${token}`)
      .send({ endpoint: "stripe" });
    expect(res.status).toBe(501);
    expect(res.body.code).toBe("NOT_AVAILABLE");
  });

  it("tests a provider with the server's own credential and ignores keys sent by the client", async () => {
    const saved = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const res = await request(app)
        .post("/api/v1/integrations/test")
        .set("Authorization", `Bearer ${token}`)
        .send({ provider: "gemini", apiKey: "AIzaSy_demo_valid_key_123456" });
      expect(res.status).toBe(200);
      expect(res.body.result.status).toBe("NOT_CONFIGURED");
      const unknown = await request(app).post("/api/v1/integrations/test").set("Authorization", `Bearer ${token}`).send({ provider: "nope" });
      expect(unknown.status).toBe(404);
    } finally {
      if (saved !== undefined) process.env.GEMINI_API_KEY = saved;
    }
  });

  it("GET /api/v1/leads returns leads list with opportunity scores", async () => {
    const res = await request(app)
      .get("/api/v1/leads")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.leads)).toBe(true);
    expect(res.body.counts).toBeDefined();
    expect(res.body.total).toBeGreaterThanOrEqual(0);
  });
});
