// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const ORG_A = `org_cpb_a_${stamp}`;
const ORG_B = `org_cpb_b_${stamp}`;
const auth = (orgId: string) =>
  `Bearer ${jwt.sign(
    { userId: "founder", email: "founder@agencyos.io", name: "Founder", role: "Founder", organizationId: orgId },
    ENV.JWT_SECRET,
    { expiresIn: "1h" }
  )}`;
const A = auth(ORG_A);
const B = auth(ORG_B);

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG_A, name: "A", slug: ORG_A, plan: "free", credits: 0 });
  await OrganizationsRepository.create({ orgId: ORG_B, name: "B", slug: ORG_B, plan: "free", credits: 0 });
});

async function client(name: string, who = A, extra: Record<string, unknown> = {}) {
  const res = await request(app).post("/api/v1/clients").set("Authorization", who).send({ name, ...extra });
  expect(res.status).toBe(201);
  return res.body.data;
}

describe("clients store only what was supplied", () => {
  it("has no placeholder phone, email, city or type", async () => {
    const c = await client("Bare Client");
    expect(c.phone).toBeUndefined();
    expect(c.email).toBeUndefined();
    expect(c.location).toBeUndefined();
    expect(c.type).toBeUndefined();
    expect(c.contactPerson).toBeUndefined();
    expect(c.totalValue).toBe(0);
    expect(c.projectsCount).toBe(0);
    expect(c.status).toBe("Onboarding");
  });

  it("rejects a missing name and an invalid email with a readable message", async () => {
    const noName = await request(app).post("/api/v1/clients").set("Authorization", A).send({ email: "a@b.in" });
    expect(noName.status).toBe(400);
    expect(noName.body.message).toContain("name");
    const badEmail = await request(app).post("/api/v1/clients").set("Authorization", A).send({ name: "X", email: "nope" });
    expect(badEmail.status).toBe(400);
  });
});

describe("projects belong to a real client of the same organization", () => {
  it("rejects an unknown or other-tenant client and counts projects on the client", async () => {
    const mine = await client("Project Owner");
    const theirs = await client("Other Tenant Client", B);

    const unknown = await request(app).post("/api/v1/projects").set("Authorization", A).send({ clientId: "cli_nope", name: "P" });
    expect(unknown.status).toBe(404);
    const crossTenant = await request(app).post("/api/v1/projects").set("Authorization", A).send({ clientId: theirs.clientId, name: "P" });
    expect(crossTenant.status).toBe(404);

    const created = await request(app)
      .post("/api/v1/projects")
      .set("Authorization", A)
      .send({ clientId: mine.clientId, name: "Website rebuild" });
    expect(created.status).toBe(201);
    expect(created.body.project).toMatchObject({ clientName: "Project Owner", budget: 0, amountDue: 0, progress: 0, status: "Active" });

    const after = await request(app).get(`/api/v1/clients/${mine.clientId}`).set("Authorization", A);
    expect(after.body.data.projectsCount).toBe(1);

    const listed = await request(app).get(`/api/v1/projects?clientId=${mine.clientId}`).set("Authorization", A);
    expect(listed.body.projects).toHaveLength(1);
  });
});

describe("invoices", () => {
  it("numbers invoices sequentially per organization and refuses other tenants' clients", async () => {
    const c = await client("Invoice Client");
    const mk = () =>
      request(app).post("/api/v1/billing/invoices").set("Authorization", A).send({ clientId: c.clientId, amount: 5000 });
    const first = await mk();
    const second = await mk();
    expect(first.status).toBe(201);
    const year = new Date().getUTCFullYear();
    expect(first.body.invoice.invoiceNumber).toBe(`INV-${year}-0001`);
    expect(second.body.invoice.invoiceNumber).toBe(`INV-${year}-0002`);
    expect(first.body.invoice).toMatchObject({ clientName: "Invoice Client", status: "Draft", currency: "INR" });
    expect(first.body.invoice.dueDate).toBeUndefined();

    const other = await client("B client", B);
    const cross = await request(app).post("/api/v1/billing/invoices").set("Authorization", A).send({ clientId: other.clientId, amount: 1 });
    expect(cross.status).toBe(404);
    const zero = await request(app).post("/api/v1/billing/invoices").set("Authorization", A).send({ clientId: c.clientId, amount: 0 });
    expect(zero.status).toBe(400);
  });

  it("follows the status transitions and records when an invoice was paid", async () => {
    const c = await client("Transition Client");
    const inv = (await request(app).post("/api/v1/billing/invoices").set("Authorization", A).send({ clientId: c.clientId, amount: 100 })).body.invoice;
    const move = (status: string) =>
      request(app).patch(`/api/v1/billing/invoices/${inv.invoiceId}`).set("Authorization", A).send({ status });

    const skip = await move("Paid");
    expect(skip.status).toBe(422);
    expect(skip.body.code).toBe("INVALID_TRANSITION");
    expect((await move("Pending")).status).toBe(200);
    const paid = await move("Paid");
    expect(paid.status).toBe(200);
    expect(paid.body.invoice.paidAt).toBeTruthy();
    const feed = await request(app).get("/api/v1/dashboard/activity").set("Authorization", A);
    const titles = feed.body.activities.map((x: { title: string }) => x.title);
    expect(titles).toContain("Invoice paid");
    expect(titles).toContain("Client added");
    expect((await move("Cancelled")).status).toBe(422);
    expect((await move("Bogus")).status).toBe(400);
  });

  it("does not hand out a fake payment link", async () => {
    const c = await client("Checkout Client");
    const inv = (await request(app).post("/api/v1/billing/invoices").set("Authorization", A).send({ clientId: c.clientId, amount: 100 })).body.invoice;
    const res = await request(app).post(`/api/v1/billing/invoices/${inv.invoiceId}/checkout`).set("Authorization", A);
    expect(res.status).toBe(501);
    expect(res.body.code).toBe("PAYMENTS_NOT_AVAILABLE");
    expect(JSON.stringify(res.body)).not.toContain("http");
  });
});
