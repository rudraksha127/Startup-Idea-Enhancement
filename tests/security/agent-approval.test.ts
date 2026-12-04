// @vitest-environment node
/**
 * Inc 1.7: approving a paused agent run must execute it exactly once, inside the approver's
 * organization only, and record who approved it.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { z } from "zod";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { AuditLogsRepository } from "../../backend/src/repositories/audit-logs.repository.js";
import { AgentsRepository } from "../../backend/src/repositories/agents.repository.js";
import { AgentOrchestrator } from "../../backend/src/modules/agents/agent-orchestrator.js";

const stamp = Date.now();
const ORG = `org_approve_${stamp}`;
const OTHER = `org_approve_other_${stamp}`;
// The built-in supervised agents are placeholders and refuse to run (AGENT_NOT_IMPLEMENTED), so the
// approval mechanics are exercised with a registered agent whose execute() is real and observable.
const AGENT = "test-supervised-agent";
AgentOrchestrator.registerAgent({
  id: AGENT,
  name: "Test Supervised Agent",
  category: "Test",
  version: "1.0.0",
  description: "Test only",
  role: "Test only",
  defaultModel: "none",
  autonomyLevel: "Supervised",
  requiresApproval: true,
  tools: [],
  inputSchema: z.object({ leadName: z.string(), businessName: z.string(), channel: z.enum(["Email", "WhatsApp"]).default("Email") }),
  outputSchema: z.object({ summary: z.string() }),
  execute: async (input: { leadName: string; businessName: string; channel: string }) => ({
    summary: `${input.channel} draft for ${input.leadName} at ${input.businessName}`,
  }),
});

function bearer(orgId: string, userId: string, role = "Founder") {
  return `Bearer ${jwt.sign({ userId, email: "a@b.io", name: "A", role, organizationId: orgId }, ENV.JWT_SECRET, {
    expiresIn: "1h",
  })}`;
}
const owner = bearer(ORG, `usr_owner_${stamp}`);
const outsider = bearer(OTHER, `usr_out_${stamp}`);

async function pausedRun(): Promise<string> {
  const res = await request(app)
    .post(`/api/v1/agents/${AGENT}/run`)
    .set("Authorization", owner)
    .send({ leadName: "Asha", businessName: "Asha Dental", channel: "Email" });
  expect(res.status).toBe(200);
  expect(res.body.status).toBe("AWAITING_APPROVAL");
  return res.body.runId as string;
}

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG, name: "Approve Org", slug: ORG, plan: "free", credits: 20 });
  await OrganizationsRepository.create({ orgId: OTHER, name: "Other Org", slug: OTHER, plan: "free", credits: 20 });
});

afterEach(() => vi.restoreAllMocks());

describe("agent run approval", () => {
  it("does not execute the agent while the run is awaiting approval", async () => {
    const def = AgentOrchestrator.getAgentDefinition(AGENT)!;
    const spy = vi.spyOn(def, "execute");
    const runId = await pausedRun();
    expect(spy).not.toHaveBeenCalled();
    expect((await AgentsRepository.findExecution(runId, ORG))?.status).toBe("PAUSED");
  });

  it("executes exactly once even when approved twice concurrently, and records the approver", async () => {
    const runId = await pausedRun();
    const def = AgentOrchestrator.getAgentDefinition(AGENT)!;
    const spy = vi.spyOn(def, "execute");

    const [a, b] = await Promise.all([
      request(app).post(`/api/v1/agents/runs/${runId}/approve`).set("Authorization", owner).send({}),
      request(app).post(`/api/v1/agents/runs/${runId}/approve`).set("Authorization", owner).send({}),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(spy).toHaveBeenCalledTimes(1);

    const ok = a.status === 200 ? a : b;
    expect(ok.body.status).toBe("COMPLETED");
    expect(ok.body.agentId).toBe(AGENT);
    expect(ok.body.outputPayload.approvedBy).toBe(`usr_owner_${stamp}`);
    expect(ok.body.outputPayload.summary).toBe("Email draft for Asha at Asha Dental");

    const stored = await AgentsRepository.findExecution(runId, ORG);
    expect(stored?.status).toBe("COMPLETED");

    const audit = await AuditLogsRepository.findByOrg(ORG, 100);
    expect(
      audit.some((l) => l.action === "agent_run.approved" && l.resource === `agent_execution:${runId}` && l.userId === `usr_owner_${stamp}`)
    ).toBe(true);

    const again = await request(app).post(`/api/v1/agents/runs/${runId}/approve`).set("Authorization", owner).send({});
    expect(again.status).toBe(409);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("another organization cannot approve the run", async () => {
    const runId = await pausedRun();
    const res = await request(app).post(`/api/v1/agents/runs/${runId}/approve`).set("Authorization", outsider).send({});
    expect(res.status).toBe(404);
    expect((await AgentsRepository.findExecution(runId, ORG))?.status).toBe("PAUSED");
  });

  it("returns 404 for an unknown run instead of a fabricated success", async () => {
    const res = await request(app).post(`/api/v1/agents/runs/run_does_not_exist/approve`).set("Authorization", owner).send({});
    expect(res.status).toBe(404);
  });

  it("marks the run FAILED (not COMPLETED) when the approved execution throws", async () => {
    const runId = await pausedRun();
    const def = AgentOrchestrator.getAgentDefinition(AGENT)!;
    vi.spyOn(def, "execute").mockRejectedValueOnce(new Error("provider down"));
    const res = await request(app).post(`/api/v1/agents/runs/${runId}/approve`).set("Authorization", owner).send({});
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect((await AgentsRepository.findExecution(runId, ORG))?.status).toBe("FAILED");
  });
});

describe("credits (S10)", () => {
  it("charges nothing for invalid input and refuses runs for an unknown organization", async () => {
    const before = (await OrganizationsRepository.findById(ORG))!.credits;
    const bad = await request(app).post(`/api/v1/agents/${AGENT}/run`).set("Authorization", owner).send({ channel: "Fax" });
    expect(bad.status).toBe(400);
    expect((await OrganizationsRepository.findById(ORG))!.credits).toBe(before);

    await expect(
      AgentOrchestrator.dispatchRun({ agentId: AGENT, organizationId: `org_missing_${stamp}`, inputPayload: { leadName: "x", businessName: "y" } })
    ).rejects.toThrow(/INSUFFICIENT_CREDITS/);
  });

  it("never overspends under concurrency", async () => {
    const orgId = `org_credits_${stamp}`;
    await OrganizationsRepository.create({ orgId, name: "C", slug: orgId, plan: "free", credits: 3 });
    const results = await Promise.all(Array.from({ length: 8 }, () => OrganizationsRepository.reserveCredits(orgId, 1)));
    expect(results.filter((r) => r !== null)).toHaveLength(3);
    expect((await OrganizationsRepository.findById(orgId))!.credits).toBe(0);
  });

  it("refunds the credit when an approved run fails", async () => {
    const runId = await pausedRun();
    const before = (await OrganizationsRepository.findById(ORG))!.credits;
    const def = AgentOrchestrator.getAgentDefinition(AGENT)!;
    vi.spyOn(def, "execute").mockRejectedValueOnce(new Error("provider down"));
    await request(app).post(`/api/v1/agents/runs/${runId}/approve`).set("Authorization", owner).send({});
    expect((await OrganizationsRepository.findById(ORG))!.credits).toBe(before + 1);
  });
});

describe("placeholder agents", () => {
  it("refuse to run instead of returning invented output, and charge nothing", async () => {
    const before = (await OrganizationsRepository.findById(ORG))!.credits;
    const res = await request(app)
      .post("/api/v1/agents/outreach-strategy/run")
      .set("Authorization", owner)
      .send({ leadName: "Asha", businessName: "Asha Dental", channel: "Email" });
    expect(res.status).toBe(501);
    expect(res.body.code).toBe("AGENT_NOT_IMPLEMENTED");
    expect(res.body.outputPayload).toBeUndefined();
    expect((await OrganizationsRepository.findById(ORG))!.credits).toBe(before);
  });
});
