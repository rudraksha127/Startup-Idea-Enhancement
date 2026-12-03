// @vitest-environment node
/**
 * S5 + S6: repository writes must be tenant-scoped, and PATCH bodies must not be able to set
 * identity, tenant or derived fields (mass assignment).
 */
import { beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { LeadsRepository } from "../../backend/src/repositories/leads.repository.js";
import { ClientsRepository } from "../../backend/src/repositories/clients.repository.js";
import { ProjectsRepository } from "../../backend/src/repositories/projects.repository.js";
import { CampaignsRepository } from "../../backend/src/repositories/campaigns.repository.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

const stamp = Date.now();
const ORG_A = `org_scope_a_${stamp}`;
const ORG_B = `org_scope_b_${stamp}`;

beforeAll(async () => {
  for (const orgId of [ORG_A, ORG_B]) {
    await OrganizationsRepository.create({ orgId, name: orgId, slug: orgId, plan: "free", credits: 0 });
  }
});

function auth(orgId: string) {
  return `Bearer ${jwt.sign(
    { userId: `u_${orgId}`, email: "x@y.io", name: "T", role: "Founder", organizationId: orgId },
    ENV.JWT_SECRET,
    { expiresIn: "1h" }
  )}`;
}

describe("repository tenant scoping (S5)", () => {
  it("update and delete with the wrong org cannot touch another tenant's lead", async () => {
    const lead = await LeadsRepository.create({
      leadId: `lead_scope_${stamp}`,
      organizationId: ORG_A,
      businessName: "Tenant A Lead",
      category: "x",
      qualificationStatus: "New",
      source: "test",
    });

    await expect(LeadsRepository.update(lead.leadId, ORG_B, { businessName: "hijacked" })).rejects.toMatchObject({ status: 404 });
    expect(await LeadsRepository.delete(lead.leadId, ORG_B)).toBe(false);

    const after = await LeadsRepository.findById(lead.leadId, ORG_A);
    expect(after?.businessName).toBe("Tenant A Lead");
  });

  it("update can never move a record to another organization", async () => {
    const lead = await LeadsRepository.create({
      leadId: `lead_move_${stamp}`,
      organizationId: ORG_A,
      businessName: "Stay Put",
      category: "x",
      qualificationStatus: "New",
      source: "test",
    });
    await LeadsRepository.update(lead.leadId, ORG_A, { organizationId: ORG_B, businessName: "Renamed" } as never);
    expect((await LeadsRepository.findById(lead.leadId, ORG_A))?.businessName).toBe("Renamed");
    expect(await LeadsRepository.findById(lead.leadId, ORG_B)).toBeNull();
  });
});

describe("PATCH mass assignment (S6)", () => {
  it("strips tenant and derived fields from a client PATCH", async () => {
    const client = await ClientsRepository.create({
      clientId: `cli_scope_${stamp}`,
      organizationId: ORG_A,
      name: "Client A",
      status: "Active",
      totalValue: 1000,
      projectsCount: 1,
    });
    const res = await request(app)
      .patch(`/api/v1/clients/${client.clientId}`)
      .set("Authorization", auth(ORG_A))
      .send({ name: "Client A2", organizationId: ORG_B, totalValue: 99999999, projectsCount: 50 });
    expect(res.status).toBe(200);

    const stored = await ClientsRepository.findById(client.clientId, ORG_A);
    expect(stored?.name).toBe("Client A2");
    expect(stored?.organizationId).toBe(ORG_A);
    expect(stored?.totalValue).toBe(1000);
    expect(stored?.projectsCount).toBe(1);
  });

  it("rejects an invalid client status", async () => {
    const client = await ClientsRepository.create({
      clientId: `cli_status_${stamp}`,
      organizationId: ORG_A,
      name: "Client S",
      status: "Active",
      totalValue: 0,
      projectsCount: 0,
    });
    const res = await request(app)
      .patch(`/api/v1/clients/${client.clientId}`)
      .set("Authorization", auth(ORG_A))
      .send({ status: "Hacked" });
    expect(res.status).toBe(400);
  });

  it("strips client id and payment ledger fields from a project PATCH", async () => {
    const project = await ProjectsRepository.create({
      projectId: `prj_scope_${stamp}`,
      clientId: "cli_real",
      organizationId: ORG_A,
      name: "Project A",
      type: "web",
      status: "Active",
      budget: 1000,
      amountPaid: 0,
      amountDue: 1000,
      progress: 10,
    });
    const res = await request(app)
      .patch(`/api/v1/projects/${project.projectId}`)
      .set("Authorization", auth(ORG_A))
      .send({ progress: 50, clientId: "cli_other", amountPaid: 1000, amountDue: 0 });
    expect(res.status).toBe(200);
    const stored = await ProjectsRepository.findById(project.projectId, ORG_A);
    expect(stored?.progress).toBe(50);
    expect(stored?.clientId).toBe("cli_real");
    expect(stored?.amountPaid).toBe(0);
  });

  it("strips send counters and the dry-run switch from a campaign PATCH", async () => {
    const campaign = await CampaignsRepository.create({
      campaignId: `cmp_scope_${stamp}`,
      organizationId: ORG_A,
      name: "Campaign A",
      service: "web",
      channel: "Email",
      audience: "clinics",
      status: "Draft",
      sentCount: 0,
      openRate: 0,
      replyRate: 0,
      meetingCount: 0,
      dryRunMode: true,
    });
    const res = await request(app)
      .patch(`/api/v1/campaigns/${campaign.campaignId}`)
      .set("Authorization", auth(ORG_A))
      .send({ name: "Campaign A2", sentCount: 5000, replyRate: 99, dryRunMode: false });
    expect(res.status).toBe(200);
    const stored = await CampaignsRepository.findById(campaign.campaignId, ORG_A);
    expect(stored?.name).toBe("Campaign A2");
    expect(stored?.sentCount).toBe(0);
    expect(stored?.dryRunMode).toBe(true);
  });

  it("another tenant cannot PATCH the client at all", async () => {
    const client = await ClientsRepository.create({
      clientId: `cli_other_${stamp}`,
      organizationId: ORG_A,
      name: "Private",
      status: "Active",
      totalValue: 0,
      projectsCount: 0,
    });
    const res = await request(app)
      .patch(`/api/v1/clients/${client.clientId}`)
      .set("Authorization", auth(ORG_B))
      .send({ name: "pwned" });
    expect(res.status).toBe(404);
  });
});
