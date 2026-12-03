// @vitest-environment node
import { beforeAll, describe, it, expect } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { UsersRepository } from "../../backend/src/repositories/users.repository.js";

const ORG = `org_teams_${Date.now()}`;
const OWNER_ID = `usr_owner_${Date.now()}`;

function tokenFor(role: string, userId = `usr_${role}_${Date.now()}`) {
  return jwt.sign(
    { userId, email: `${role.toLowerCase()}@agencyos.io`, name: role, role, organizationId: ORG },
    ENV.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

const owner = tokenFor("Founder", OWNER_ID);
const admin = tokenFor("Admin");
const operator = tokenFor("Operator");

async function invite(token: string, role: string) {
  return request(app)
    .post("/api/v1/teams/invite")
    .set("Authorization", `Bearer ${token}`)
    .send({ email: `m-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@agencyos.io`, name: "Member", role });
}

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG, name: "Teams Org", slug: ORG, plan: "free", credits: 1 });
  await UsersRepository.create({
    userId: OWNER_ID,
    organizationId: ORG,
    name: "Owner",
    email: `owner-${Date.now()}@agencyos.io`,
    passwordHash: "x",
    role: "Founder",
  });
});

describe("Teams: membership within a tenant", () => {
  it("lists real members only (no auto-seeded founder) and never claims 2FA", async () => {
    const res = await request(app).get("/api/v1/teams/members").set("Authorization", `Bearer ${owner}`);
    expect(res.status).toBe(200);
    expect(res.body.data.map((m: any) => m.id)).toContain(OWNER_ID);
    expect(res.body.data.every((m: any) => m.twoFactor === false)).toBe(true);
  });

  it("validates email and role on invite", async () => {
    const bad = await request(app)
      .post("/api/v1/teams/invite")
      .set("Authorization", `Bearer ${owner}`)
      .send({ email: "not-an-email", role: "Operator" });
    expect(bad.status).toBe(400);
    const badRole = await request(app)
      .post("/api/v1/teams/invite")
      .set("Authorization", `Bearer ${owner}`)
      .send({ email: "valid@agencyos.io", role: "SuperGodMode" });
    expect(badRole.status).toBe(400);
    const ok = await invite(owner, "Operator");
    expect(ok.status).toBe(201);
    expect(ok.body.data.role).toBe("Operator");
  });

  it("lets an admin change a member's role and remove a member", async () => {
    const inv = await invite(owner, "Operator");
    const id = inv.body.data.id;
    const upd = await request(app)
      .patch(`/api/v1/teams/members/${id}`)
      .set("Authorization", `Bearer ${admin}`)
      .send({ role: "Developer" });
    expect(upd.status).toBe(200);
    expect(upd.body.data.role).toBe("Developer");
    const del = await request(app).delete(`/api/v1/teams/members/${id}`).set("Authorization", `Bearer ${admin}`);
    expect(del.status).toBe(200);
    expect(del.body.data.removedId).toBe(id);
  });
});

describe("Teams RBAC (S7)", () => {
  it("forbids a regular member from inviting, changing roles or removing members", async () => {
    const inv = await invite(owner, "Operator");
    const id = inv.body.data.id;
    expect((await invite(operator, "Operator")).status).toBe(403);
    expect(
      (await request(app).patch(`/api/v1/teams/members/${id}`).set("Authorization", `Bearer ${operator}`).send({ role: "Admin" })).status
    ).toBe(403);
    expect((await request(app).delete(`/api/v1/teams/members/${id}`).set("Authorization", `Bearer ${operator}`)).status).toBe(403);
  });

  it("forbids an admin from granting ownership or touching the owner", async () => {
    const inv = await invite(owner, "Operator");
    const id = inv.body.data.id;
    expect(
      (await request(app).patch(`/api/v1/teams/members/${id}`).set("Authorization", `Bearer ${admin}`).send({ role: "Founder" })).status
    ).toBe(403);
    expect((await invite(admin, "Founder")).status).toBe(403);
    expect(
      (await request(app).patch(`/api/v1/teams/members/${OWNER_ID}`).set("Authorization", `Bearer ${admin}`).send({ role: "Operator" })).status
    ).toBe(403);
    expect((await request(app).delete(`/api/v1/teams/members/${OWNER_ID}`).set("Authorization", `Bearer ${admin}`)).status).toBe(403);
  });

  it("keeps at least one owner", async () => {
    const res = await request(app)
      .patch(`/api/v1/teams/members/${OWNER_ID}`)
      .set("Authorization", `Bearer ${owner}`)
      .send({ role: "Admin" });
    expect(res.status).toBe(409);
  });

  it("forbids a regular member from renaming the organization", async () => {
    const res = await request(app)
      .patch("/api/v1/settings")
      .set("Authorization", `Bearer ${operator}`)
      .send({ organizationName: "Hijacked" });
    expect(res.status).toBe(403);
  });

  it("forbids a regular member from approving agent runs", async () => {
    const res = await request(app)
      .post("/api/v1/agents/runs/run_x/approve")
      .set("Authorization", `Bearer ${operator}`)
      .send({});
    expect(res.status).toBe(403);
  });
});
