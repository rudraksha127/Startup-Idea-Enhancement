// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const ORG = `org_dash_${stamp}`;
const EMPTY = `org_dash_empty_${stamp}`;

const auth = (orgId: string) =>
  `Bearer ${jwt.sign(
    { userId: "founder", email: "founder@agencyos.io", name: "Founder", role: "Founder", organizationId: orgId },
    ENV.JWT_SECRET,
    { expiresIn: "1h" }
  )}`;

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG, name: "Dash", slug: ORG, plan: "free", credits: 1 });
  await OrganizationsRepository.create({ orgId: EMPTY, name: "Empty", slug: EMPTY, plan: "free", credits: 1 });
});

describe("dashboard metrics come from stored rows only", () => {
  it("returns zeros, empty series and no trends for an empty workspace", async () => {
    const res = await request(app).get("/api/v1/dashboard/metrics").set("Authorization", auth(EMPTY));
    expect(res.status).toBe(200);
    expect(res.body.metrics).toEqual({
      totalLeads: 0,
      activePipeline: 0,
      meetingOrLater: 0,
      won: 0,
      activeClients: 0,
      leadsThisMonth: 0,
      leadsTrend: null,
    });
    expect(res.body.growthHistory).toEqual([]);
    expect(res.body.sources).toEqual([]);
    expect(res.body.revenueOverview).toMatchObject({ totalPaid: 0, outstanding: 0, trend: null, monthly: [] });
    expect(res.body.agents).toEqual([]);

    const act = await request(app).get("/api/v1/dashboard/activity").set("Authorization", auth(EMPTY));
    expect(act.status).toBe(200);
    expect(act.body.activities).toEqual([]);
  });

  it("counts leads, stages, sources and activity for this organization only", async () => {
    const A = auth(ORG);
    const one = await request(app).post("/api/v1/leads").set("Authorization", A).send({ businessName: "Dash Cafe" });
    const two = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", A)
      .send({ businessName: "Dash Salon", source: "CSV Import" });
    expect(one.status).toBe(201);
    expect(two.status).toBe(201);
    const moved = await request(app)
      .patch(`/api/v1/leads/${one.body.lead.leadId}`)
      .set("Authorization", A)
      .send({ stage: "Meeting" });
    expect(moved.status).toBe(200);

    const res = await request(app).get("/api/v1/dashboard/metrics").set("Authorization", A);
    expect(res.status).toBe(200);
    expect(res.body.metrics).toMatchObject({ totalLeads: 2, activePipeline: 1, meetingOrLater: 1, won: 0, leadsThisMonth: 2 });
    expect(res.body.leadsByStage).toMatchObject({ Prospect: 1, Meeting: 1 });
    const thisMonth = res.body.growthHistory[res.body.growthHistory.length - 1];
    expect(thisMonth).toMatchObject({ leadsFound: 2, meetings: 1 });
    expect(res.body.sources.map((s: { name: string }) => s.name).sort()).toEqual(["CSV Import", "Manual Entry"]);
    expect(res.body.sources.every((s: { percentage: number }) => s.percentage === 50)).toBe(true);

    const act = await request(app).get("/api/v1/dashboard/activity").set("Authorization", A);
    const titles = act.body.activities.map((a: { title: string }) => a.title);
    expect(titles).toContain("Moved to Meeting");
    expect(titles.filter((t: string) => t === "Lead added")).toHaveLength(2);
    expect(act.body.activities[0].href).toMatch(/^\/leads\//);

    // The empty organization still sees nothing.
    const other = await request(app).get("/api/v1/dashboard/metrics").set("Authorization", auth(EMPTY));
    expect(other.body.metrics.totalLeads).toBe(0);
  });
});
