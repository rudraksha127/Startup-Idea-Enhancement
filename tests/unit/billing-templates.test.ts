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

  it("GET /api/v1/templates starts empty: no built-in demo catalogue", async () => {
    const res = await request(app).get("/api/v1/templates").set("Authorization", authHeader);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.templates).toEqual([]);
  });

  it("creates, edits and deletes the organization's own service package", async () => {
    const res = await request(app)
      .post("/api/v1/templates")
      .set("Authorization", authHeader)
      .send({ name: "Cafe website", category: "Website", basePrice: 25000, features: ["Menu page", "WhatsApp button"] });
    expect(res.status).toBe(201);
    expect(res.body.template).toMatchObject({ name: "Cafe website", basePrice: 25000, features: ["Menu page", "WhatsApp button"] });
    expect(res.body.template.rating).toBeUndefined();

    const id = res.body.template.id;
    const upd = await request(app).patch(`/api/v1/templates/${id}`).set("Authorization", authHeader).send({ basePrice: 30000 });
    expect(upd.body.template.basePrice).toBe(30000);

    // Another organization cannot see it.
    const other = `Bearer ${jwt.sign({ userId: "u2", email: "o@x.io", name: "O", role: "Founder", organizationId: "other-org-tpl" }, ENV.JWT_SECRET, { expiresIn: "1h" })}`;
    expect((await request(app).get(`/api/v1/templates/${id}`).set("Authorization", other)).status).toBe(404);

    expect((await request(app).delete(`/api/v1/templates/${id}`).set("Authorization", authHeader)).status).toBe(200);
    expect((await request(app).get(`/api/v1/templates/${id}`).set("Authorization", authHeader)).status).toBe(404);
  });

  it("rejects a package without a name", async () => {
    const res = await request(app).post("/api/v1/templates").set("Authorization", authHeader).send({ category: "Website" });
    expect(res.status).toBe(400);
  });

  it("applying a package starts a real project for an existing client at the package price", async () => {
    const pkg = (
      await request(app).post("/api/v1/templates").set("Authorization", authHeader).send({ name: "Clinic site", category: "Website", basePrice: 40000 })
    ).body.template;
    const noClient = await request(app).post(`/api/v1/templates/${pkg.id}/apply`).set("Authorization", authHeader).send({ clientId: "cli_missing" });
    expect(noClient.status).toBe(404);

    const clientId = await newClient("Spice Villa");
    const res = await request(app).post(`/api/v1/templates/${pkg.id}/apply`).set("Authorization", authHeader).send({ clientId, projectName: "Spice Villa site" });
    expect(res.status).toBe(201);
    expect(res.body.project).toMatchObject({ name: "Spice Villa site", clientName: "Spice Villa", budget: 40000, progress: 0 });
  });

  it("returns 404 for an unknown package instead of using another one", async () => {
    const res = await request(app).post("/api/v1/templates/does-not-exist/apply").set("Authorization", authHeader).send({ clientId: "x" });
    expect(res.status).toBe(404);
  });
});
