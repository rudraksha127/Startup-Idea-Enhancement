import { describe, it, expect } from "vitest";
import request from "supertest";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app";
import { ENV } from "../../backend/src/config/env";
import { activeModules, getModule } from "../../backend/src/modules/index";

const authHeader = `Bearer ${jwt.sign(
  {
    userId: "test-user-id",
    email: "founder@agencyos.io",
    name: "Test Founder",
    role: "Founder",
    organizationId: "507f191e810c19729de860ea",
  },
  ENV.JWT_SECRET,
  { expiresIn: "1h" }
)}`;

describe("Backend Modular Architecture & Registry", () => {
  it("registers all core vertical slice modules", () => {
    const moduleNames = activeModules.map((m) => m.name);
    expect(moduleNames).toContain("health");
    expect(moduleNames).toContain("auth");
    expect(moduleNames).toContain("leads");
    expect(moduleNames).toContain("clients");
    expect(moduleNames).toContain("projects");
    expect(moduleNames).toContain("campaigns");
    expect(moduleNames).toContain("agents");
    expect(moduleNames).toContain("dashboard");
    expect(moduleNames).toContain("analytics");
    expect(moduleNames).toContain("settings");
  });

  it("can lookup any module by name via getModule", () => {
    const leadsMod = getModule("leads");
    expect(leadsMod).toBeDefined();
    expect(leadsMod?.name).toBe("leads");
    expect(leadsMod?.routePrefix).toBe("/leads");
    expect(leadsMod?.router).toBeDefined();

    const authMod = getModule("auth");
    expect(authMod?.name).toBe("auth");
    expect(authMod?.routePrefix).toBe("/auth");

    const nonExistent = getModule("does_not_exist");
    expect(nonExistent).toBeUndefined();
  });

  it("GET /api/v1/analytics returns structured analytics overview", async () => {
    const res = await request(app)
      .get("/api/v1/analytics")
      .set("Authorization", authHeader);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.kpis).toBeDefined();
    expect(res.body.data.funnel).toBeInstanceOf(Array);
    expect(res.body.data.channelPerformance).toBeInstanceOf(Array);
  });

  it("GET /api/v1/settings returns the organization and factual compliance status", async () => {
    const orgId = "507f191e810c19729de860ea";
    if (!(await OrganizationsRepository.findById(orgId))) {
      await OrganizationsRepository.create({ orgId, name: "Modules Org", slug: orgId, plan: "free", credits: 0 });
    }
    const res = await request(app)
      .get("/api/v1/settings")
      .set("Authorization", authHeader);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const facts = Object.fromEntries(res.body.data.compliance.map((f: { id: string; inPlace: boolean }) => [f.id, f.inPlace]));
    expect(facts.no_maps_scraping).toBe(true);
    expect(facts.no_outbound_sending).toBe(true);
    // The opt-out list and the approval step exist (outreach module, Inc 3.8).
    expect(facts.suppression_list).toBe(true);
    expect(facts.human_approval).toBe(true);
  });

  it("GET /api/v1/campaigns returns campaigns collection", async () => {
    const res = await request(app)
      .get("/api/v1/campaigns")
      .set("Authorization", authHeader);
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toBeDefined();
  });
});

