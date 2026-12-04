// @vitest-environment node
import { beforeAll, describe, it, expect } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { AgentOrchestrator } from "../../backend/src/modules/agents/agent-orchestrator.js";
import { CANONICAL_AGENTS } from "../../backend/src/modules/agents/definitions/index.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

// Runs cost credits, and an unknown organization gets none, so the tenants must really exist.
beforeAll(async () => {
  for (const orgId of ["test-org-1", "507f191e810c19729de860ea"]) {
    if (!(await OrganizationsRepository.findById(orgId))) {
      await OrganizationsRepository.create({ orgId, name: orgId, slug: orgId, plan: "free", credits: 50 });
    }
  }
});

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

describe("13 Canonical AI Agents & Orchestrator", () => {
  it("registers exactly 13 canonical system agents with valid definitions", () => {
    const agents = AgentOrchestrator.getRegisteredAgents();
    expect(agents.length).toBe(13);

    const ids = agents.map((a) => a.id);
    expect(ids).toContain("market-research");
    expect(ids).toContain("prospect-discovery");
    expect(ids).toContain("lead-enrichment");
    expect(ids).toContain("website-audit");
    expect(ids).toContain("lead-qualification");
    expect(ids).toContain("outreach-strategy");
    expect(ids).toContain("reply-classification");
    expect(ids).toContain("meeting-coordination");
    expect(ids).toContain("proposal-scope");
    expect(ids).toContain("client-onboarding");
    expect(ids).toContain("project-planning");
    expect(ids).toContain("website-qa");
    expect(ids).toContain("maintenance-monitoring");
  });

  it("every agent has inputSchema, outputSchema, tools and autonomyLevel", () => {
    for (const agent of CANONICAL_AGENTS) {
      expect(agent.id).toBeDefined();
      expect(agent.name).toBeDefined();
      expect(agent.version).toBe("1.0.0");
      expect(agent.inputSchema).toBeDefined();
      expect(agent.outputSchema).toBeDefined();
      expect(Array.isArray(agent.tools)).toBe(true);
      expect(["Supervised", "Semi-Autonomous", "Autonomous"]).toContain(agent.autonomyLevel);
    }
  });

  it("refuses placeholder agents (market research, proposal, website audit) instead of returning invented output", async () => {
    for (const [agentId, inputPayload] of [
      ["market-research", { industry: "Independent Bakeries", location: "Indore, MP" }],
      ["proposal-scope", { clientName: "Spice Junction Bistro", packageTier: "Growth" }],
      ["website-audit", { url: "https://theurbankitchen.in" }],
    ] as const) {
      await expect(AgentOrchestrator.dispatchRun({ agentId, organizationId: "test-org-1", inputPayload })).rejects.toMatchObject({
        status: 501,
        code: "AGENT_NOT_IMPLEMENTED",
      });
    }
  });

  it("scores a lead only from what it is given and lists what is unknown", async () => {
    const result = await AgentOrchestrator.dispatchRun({
      agentId: "lead-qualification",
      organizationId: "test-org-1",
      inputPayload: { businessName: "Sharma Dental", hasWebsite: false },
    });
    expect(result.status).toBe("COMPLETED");
    expect(result.outputPayload).toMatchObject({
      leadScore: 50,
      scoreBreakdown: { websiteOpportunity: 50, reputationWeight: 0 },
      unknowns: ["Google rating", "Review count"],
    });

    const known = await AgentOrchestrator.dispatchRun({
      agentId: "lead-qualification",
      organizationId: "test-org-1",
      inputPayload: { businessName: "Sharma Dental", hasWebsite: true, websiteScore: 40, rating: 4.5, reviewsCount: 80 },
    });
    expect(known.outputPayload).toMatchObject({ leadScore: 30 + 25 + 10, qualificationTier: "Tier 2 (Warm)", unknowns: [] });
  });

  it("classifies replies by explicit keyword rules and says when none matched", async () => {
    const run = (replyText: string) =>
      AgentOrchestrator.dispatchRun({ agentId: "reply-classification", organizationId: "test-org-1", inputPayload: { replyText } });
    expect((await run("Please stop emailing us")).outputPayload).toMatchObject({ category: "Not Interested / Opt-Out", requiresOptOut: true });
    expect((await run("What would this cost?")).outputPayload).toMatchObject({ category: "Pricing Question", matchedRule: "cost" });
    expect((await run("Can we talk tomorrow?")).outputPayload).toMatchObject({ category: "Meeting Request" });
    expect((await run("Thanks, noted.")).outputPayload).toMatchObject({ category: "Unclassified", matchedRule: null });
    await expect(run("")).rejects.toMatchObject({ status: 400 });
  });

  it("GET /api/v1/agents returns all 13 system agents via REST API", async () => {
    const res = await request(app)
      .get("/api/v1/agents")
      .set("Authorization", authHeader);
    expect(res.status).toBe(200);
    expect(res.body.agents).toBeDefined();
    expect(res.body.agents.length).toBe(13);
    const available = res.body.agents.filter((a: { available: boolean }) => a.available).map((a: { agentId: string }) => a.agentId);
    expect(available.sort()).toEqual(["lead-qualification", "reply-classification"]);
  });
});

