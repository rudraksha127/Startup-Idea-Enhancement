// @vitest-environment node
import { beforeAll, describe, it, expect } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

beforeAll(async () => {
  if (!(await OrganizationsRepository.findById("test-org-id"))) {
    await OrganizationsRepository.create({ orgId: "test-org-id", name: "Test Org", slug: "test-org-id", plan: "free", credits: 0 });
  }
});

/** Invoices are raised against a real client of the organization. */
async function newClient(name: string): Promise<string> {
  const res = await request(app).post("/api/v1/clients").set("Authorization", authHeader).send({ name });
  expect(res.status).toBe(201);
  return res.body.data.clientId;
}

const authHeader = `Bearer ${jwt.sign(
  {
    userId: "test-user-id",
    email: "founder@agencyos.io",
    name: "Test Founder",
    role: "Founder",
    organizationId: "test-org-id",
  },
  ENV.JWT_SECRET,
  { expiresIn: "1h" }
)}`;

describe("Billing & Website Templates Modules", () => {
  it("GET /api/v1/billing/invoices starts empty: no seeded or placeholder invoices", async () => {
    const res = await request(app).get("/api/v1/billing/invoices").set("Authorization", authHeader);
    expect(res.status).toBe(200);
    expect(res.body.invoices).toEqual([]);
  });

  it("GET /api/v1/billing/invoices returns collection of invoices", async () => {
    await request(app)
      .post("/api/v1/billing/invoices")
      .set("Authorization", authHeader)
      .send({ clientId: await newClient("Listed Client"), projectTitle: "Site", amount: 1000, status: "Pending" });
    const res = await request(app)
      .get("/api/v1/billing/invoices")
      .set("Authorization", authHeader);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.invoices)).toBe(true);
    expect(res.body.invoices.length).toBeGreaterThan(0);
  });

  it("POST /api/v1/billing/invoices creates a new invoice", async () => {
    const res = await request(app)
      .post("/api/v1/billing/invoices")
      .set("Authorization", authHeader)
      .send({
        clientId: await newClient("Test Bistro Client"),
        projectTitle: "Next.js 15 Website",
        amount: 55000,
        dueDate: "2026-05-30",
        status: "Pending",
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.invoice.clientName).toBe("Test Bistro Client");
    expect(res.body.invoice.amount).toBe(55000);
    expect(res.body.invoice.invoiceNumber).toMatch(/^INV-\d{4}-\d+/);
  });

  it("GET /api/v1/billing/metrics aggregates total billed and paid amounts", async () => {
    const res = await request(app)
      .get("/api/v1/billing/metrics")
      .set("Authorization", authHeader);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.metrics.totalBilled).toBeGreaterThan(0);
    expect(res.body.metrics.currency).toBe("INR");
  });

  it("GET /api/v1/templates returns industry website templates", async () => {
    const res = await request(app)
      .get("/api/v1/templates")
      .set("Authorization", authHeader);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(Array.isArray(res.body.templates)).toBe(true);
    expect(res.body.templates.length).toBeGreaterThan(0);
  });

  it("POST /api/v1/templates creates a custom website template", async () => {
    const res = await request(app)
      .post("/api/v1/templates")
      .set("Authorization", authHeader)
      .send({
        name: "Artisan Roastery Template",
        category: "Cafe",
        description: "Specialty coffee roastery template with dynamic menu",
        features: ["Menu filtering", "Subscription bag checkout"],
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.template.name).toBe("Artisan Roastery Template");
    expect(res.body.template.isCustom).toBe(true);
  });

  it("POST /api/v1/templates/:id/apply converts template into a new project workspace", async () => {
    const res = await request(app)
      .post("/api/v1/templates/tpl-1/apply")
      .set("Authorization", authHeader)
      .send({
        projectName: "Spice Villa Redesign",
        clientName: "Spice Villa",
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.applied).toBe(true);
    expect(res.body.project.title).toContain("Spice Villa");
  });

  it("POST /api/v1/templates/:id/apply returns 404 for an unknown template instead of using another one", async () => {
    const res = await request(app)
      .post("/api/v1/templates/does-not-exist/apply")
      .set("Authorization", authHeader)
      .send({ projectName: "X" });
    expect(res.status).toBe(404);
  });

  it("template catalogue reports no invented ratings or usage counts", async () => {
    const res = await request(app).get("/api/v1/templates").set("Authorization", authHeader);
    for (const t of res.body.templates) {
      expect(t.rating).toBeNull();
      expect(t.usesCount).toBeNull();
    }
  });
});
