// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const ORG_A = `org_pipe_a_${stamp}`;
const ORG_B = `org_pipe_b_${stamp}`;

function auth(orgId: string, userId = "founder") {
  return `Bearer ${jwt.sign(
    { userId, email: `${userId}@agencyos.io`, name: "Test Founder", role: "Founder", organizationId: orgId },
    ENV.JWT_SECRET,
    { expiresIn: "1h" }
  )}`;
}
const A = auth(ORG_A);
const B = auth(ORG_B);

async function create(body: Record<string, unknown>, who = A) {
  return request(app).post("/api/v1/leads").set("Authorization", who).send(body);
}

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG_A, name: "A", slug: ORG_A, plan: "free", credits: 1 });
  await OrganizationsRepository.create({ orgId: ORG_B, name: "B", slug: ORG_B, plan: "free", credits: 1 });
});

describe("lead create: no fabricated fields, deterministic dedupe", () => {
  it("stores only what was supplied and starts at Prospect", async () => {
    const res = await create({ businessName: "Plain Bakery" });
    expect(res.status).toBe(201);
    const lead = res.body.lead;
    expect(lead.id).toBe(lead.leadId);
    expect(lead.stage).toBe("Prospect");
    expect(lead.rating).toBeUndefined();
    expect(lead.reviewCount).toBeUndefined();
    expect(lead.opportunityScore).toBeUndefined();
    expect(lead.city).toBeUndefined();
    expect(lead.source).toBe("Manual Entry");
    expect(lead.allowedNextStages).toContain("Qualified");
  });

  it("rejects the same company domain, phone or email with 409 and names the original", async () => {
    const first = await create({ businessName: "Acme Dental", website: "https://www.acme-dental.in/contact", phone: "98765 11111" });
    expect(first.status).toBe(201);

    const byDomain = await create({ businessName: "Acme Dental Clinic", email: "hello@acme-dental.in" });
    expect(byDomain.status).toBe(409);
    expect(byDomain.body).toMatchObject({ code: "DUPLICATE_LEAD", reason: "domain", duplicateOf: first.body.lead.leadId });

    const byPhone = await create({ businessName: "Other Name", phone: "+91-98765-11111" });
    expect(byPhone.status).toBe(409);
    expect(byPhone.body.reason).toBe("phone");

    const withEmail = await create({ businessName: "Mail Person", email: "Owner@Gmail.com" });
    expect(withEmail.status).toBe(201);
    const byEmail = await create({ businessName: "Mail Person 2", email: "owner@gmail.com" });
    expect(byEmail.status).toBe(409);
    expect(byEmail.body.reason).toBe("email");

    // Free-mail domains are not a company identity.
    expect((await create({ businessName: "Another Gmail User", email: "someone@gmail.com" })).status).toBe(201);
    // Another organization may hold the same business.
    expect((await create({ businessName: "Acme Dental", website: "acme-dental.in" }, B)).status).toBe(201);
  });

  it("lets only one of two concurrent identical creates succeed", async () => {
    const body = { businessName: "Race Co", website: `race-${stamp}.com` };
    const [r1, r2] = await Promise.all([create(body), create(body)]);
    expect([r1.status, r2.status].sort()).toEqual([201, 409]);
  });

  it("rejects bad input", async () => {
    expect((await create({ businessName: "" })).status).toBe(400);
    expect((await create({ businessName: "X", email: "not-an-email" })).status).toBe(400);
    expect((await create({ businessName: "X", rating: 9 })).status).toBe(400);
  });
});

describe("stage moves", () => {
  it("enforces the transition table, records history, and handles Lost/reopen", async () => {
    const id = (await create({ businessName: "Stage Corp" })).body.lead.id;
    const patch = (body: Record<string, unknown>, who = A) =>
      request(app).patch(`/api/v1/leads/${id}`).set("Authorization", who).send(body);

    expect((await patch({ stage: "Qualified" })).status).toBe(200);
    const skip = await patch({ stage: "Proposal" });
    expect(skip.status).toBe(200);
    const back2 = await patch({ stage: "Interested" });
    expect(back2.status).toBe(422);
    expect(back2.body).toMatchObject({ code: "INVALID_TRANSITION", from: "Proposal", to: "Interested" });
    expect((await patch({ stage: "Contacted" })).status).toBe(400);

    const lost = await patch({ stage: "Lost", lostReason: "Budget too small" });
    expect(lost.status).toBe(200);
    expect(lost.body.lead.lostReason).toBe("Budget too small");
    expect(lost.body.lead.allowedNextStages).toEqual(["Prospect"]);
    const reopened = await patch({ stage: "Prospect" });
    expect(reopened.body.lead.stage).toBe("Prospect");
    expect(reopened.body.lead.lostReason).toBeUndefined();

    // Other tenants cannot move it.
    expect((await patch({ stage: "Qualified" }, B)).status).toBe(404);

    const detail = await request(app).get(`/api/v1/leads/${id}`).set("Authorization", A);
    expect(detail.status).toBe(200);
    expect(detail.body.lead.stageHistory.map((e: { toStage: string }) => e.toStage)).toEqual([
      "Prospect", "Qualified", "Proposal", "Lost", "Prospect",
    ]);
    expect(detail.body.lead.stageHistory[3].reason).toBe("Budget too small");
  });

  it("filters and counts by stage", async () => {
    const list = await request(app).get("/api/v1/leads?stage=Prospect&limit=100").set("Authorization", A);
    expect(list.status).toBe(200);
    expect(list.body.leads.every((l: { stage: string }) => l.stage === "Prospect")).toBe(true);
    expect(list.body.counts.Prospect).toBe(list.body.total);
    expect(list.body.counts.All).toBeGreaterThanOrEqual(list.body.total);
    expect((await request(app).get("/api/v1/leads?stage=Bogus").set("Authorization", A)).status).toBe(400);
  });
});

describe("notes, delete, export, import", () => {
  it("adds and lists notes per tenant", async () => {
    const id = (await create({ businessName: "Notes Ltd" })).body.lead.id;
    const add = await request(app).post(`/api/v1/leads/${id}/notes`).set("Authorization", A).send({ text: "Called, wants a quote" });
    expect(add.status).toBe(201);
    expect(add.body.note.author).toBe("Test Founder");
    expect((await request(app).post(`/api/v1/leads/${id}/notes`).set("Authorization", A).send({ text: "  " })).status).toBe(400);
    const list = await request(app).get(`/api/v1/leads/${id}/notes`).set("Authorization", A);
    expect(list.body.notes.map((n: { text: string }) => n.text)).toEqual(["Called, wants a quote"]);
    expect((await request(app).get(`/api/v1/leads/${id}/notes`).set("Authorization", B)).status).toBe(404);
  });

  it("deletes an unconverted lead but refuses a converted one", async () => {
    const id = (await create({ businessName: "Delete Me" })).body.lead.id;
    expect((await request(app).delete(`/api/v1/leads/${id}`).set("Authorization", B)).status).toBe(404);
    expect((await request(app).delete(`/api/v1/leads/${id}`).set("Authorization", A)).status).toBe(200);
    expect((await request(app).get(`/api/v1/leads/${id}`).set("Authorization", A)).status).toBe(404);

    const won = (await create({ businessName: "Keep Me" })).body.lead.id;
    await request(app).patch(`/api/v1/leads/${won}`).set("Authorization", A).send({ stage: "Meeting" });
    expect((await request(app).post(`/api/v1/leads/${won}/convert`).set("Authorization", A).send({})).status).toBe(201);
    const del = await request(app).delete(`/api/v1/leads/${won}`).set("Authorization", A);
    expect(del.status).toBe(409);
  });

  it("exports CSV with formula injection neutralised and only the tenant's leads", async () => {
    await create({ businessName: "=HYPERLINK(\"http://evil\")" });
    const res = await request(app).get("/api/v1/leads/export").set("Authorization", A);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.text.split("\r\n")[0]).toMatch(/^Lead ID,Business Name,/);
    expect(res.text).toContain("'=HYPERLINK");
    expect(res.text).not.toMatch(/(^|,)=HYPERLINK/m);
    const other = await request(app).get("/api/v1/leads/export").set("Authorization", B);
    expect(other.text).not.toContain("HYPERLINK");
  });

  it("imports CSV rows with the same dedupe as manual create", async () => {
    const csv = [
      "Company,Email,Phone,Website,City",
      `Import One,one@imp-${stamp}.in,,,Indore`,
      `Import One Again,sales@imp-${stamp}.in,,,`, // same company domain as row 1
      ",,,,", // blank: dropped by the parser
      "No Email Co,not-an-email,,,",
      `Import Two,,98765 22222,,`,
    ].join("\n");
    const res = await request(app).post("/api/v1/leads/import").set("Authorization", A).send({ csv, source: "Test list" });
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(2);
    expect(res.body.duplicates).toEqual([
      expect.objectContaining({ row: 2, businessName: "Import One Again", reason: "domain" }),
    ]);
    expect(res.body.invalid).toEqual([expect.objectContaining({ row: 3 })]);
    expect(res.body.leads[0]).toMatchObject({ businessName: "Import One", city: "Indore", source: "Test list", stage: "Prospect" });

    const bad = await request(app).post("/api/v1/leads/import").set("Authorization", A).send({ csv: "Foo,Bar\n1,2" });
    expect(bad.status).toBe(422);
  });
});
