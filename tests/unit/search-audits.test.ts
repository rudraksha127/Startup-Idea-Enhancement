// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { LeadsRepository } from "../../backend/src/repositories/leads.repository.js";

const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const ORG = `org_search_${stamp}`;
const OTHER = `org_search_other_${stamp}`;
const bearer = (orgId: string) =>
  `Bearer ${jwt.sign({ userId: `u_${orgId}`, email: "a@b.io", name: "A", role: "Founder", organizationId: orgId }, ENV.JWT_SECRET, { expiresIn: "1h" })}`;

let leadId = "";

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG, name: "Search Org", slug: ORG, plan: "free", credits: 1 });
  await OrganizationsRepository.create({ orgId: OTHER, name: "Other Org", slug: OTHER, plan: "free", credits: 1 });
  const res = await request(app)
    .post("/api/v1/leads")
    .set("Authorization", bearer(ORG))
    .send({ businessName: "Kothari 100% Physio_Care", website: "https://kothari.example", city: "Indore" });
  expect(res.status).toBe(201);
  leadId = res.body.lead.leadId;
});

describe("header search", () => {
  it("finds the organization's own leads by name, and only theirs", async () => {
    const mine = await request(app).get("/api/v1/search?q=kothari").set("Authorization", bearer(ORG));
    expect(mine.status).toBe(200);
    expect(mine.body.results).toEqual([expect.objectContaining({ id: leadId, type: "lead", href: `/leads/${leadId}` })]);

    const theirs = await request(app).get("/api/v1/search?q=kothari").set("Authorization", bearer(OTHER));
    expect(theirs.body.results).toEqual([]);
  });

  it("matches % and _ literally and ignores one-letter queries", async () => {
    expect((await request(app).get("/api/v1/search?q=100%25").set("Authorization", bearer(ORG))).body.results).toHaveLength(1);
    expect((await request(app).get("/api/v1/search?q=%25%25").set("Authorization", bearer(ORG))).body.results).toHaveLength(0);
    expect((await request(app).get("/api/v1/search?q=k").set("Authorization", bearer(ORG))).body.results).toEqual([]);
  });

  it("requires sign-in", async () => {
    expect((await request(app).get("/api/v1/search?q=kothari")).status).toBe(401);
  });
});

describe("audit history", () => {
  it("lists only stored audits of the organization, with the lead's name", async () => {
    const empty = await request(app).get("/api/v1/leads/audits").set("Authorization", bearer(ORG));
    expect(empty.status).toBe(200);
    expect(empty.body.audits).toEqual([]);

    await LeadsRepository.saveAudit({
      auditId: "",
      leadId,
      organizationId: ORG,
      performanceScore: 61,
      seoScore: 70,
      accessibilityScore: 55,
      mobileScore: 40,
      detectedTech: "WordPress",
      issuesJson: JSON.stringify([{ type: "critical", title: "Missing Mobile Viewport Meta Tag", detail: "x" }]),
    });

    const res = await request(app).get("/api/v1/leads/audits").set("Authorization", bearer(ORG));
    expect(res.body.audits).toHaveLength(1);
    expect(res.body.audits[0]).toMatchObject({
      leadId,
      businessName: "Kothari 100% Physio_Care",
      website: "https://kothari.example",
      performanceScore: 61,
      detectedTech: ["WordPress"],
    });
    expect((await request(app).get("/api/v1/leads/audits").set("Authorization", bearer(OTHER))).body.audits).toEqual([]);
  });
});
