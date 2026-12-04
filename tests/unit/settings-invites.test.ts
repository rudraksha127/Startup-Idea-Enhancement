// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const ORG = `org_inv_${stamp}`;
const token = (role: string) =>
  `Bearer ${jwt.sign({ userId: `usr_${role}_${stamp}`, email: `${role}@x.io`, name: role, role, organizationId: ORG }, ENV.JWT_SECRET, { expiresIn: "1h" })}`;
const OWNER = token("Founder");
const OPERATOR = token("Operator");

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG, name: "Invite Studio", slug: ORG, plan: "free", credits: 3 });
});

describe("settings", () => {
  it("returns the stored organization and itemised compliance, with no invented defaults", async () => {
    const res = await request(app).get("/api/v1/settings").set("Authorization", OWNER);
    expect(res.status).toBe(200);
    expect(res.body.data.organization).toMatchObject({ id: ORG, name: "Invite Studio", credits: 3 });
    expect(Array.isArray(res.body.data.compliance)).toBe(true);
    expect(res.body.data.notifications).toBeUndefined();
    expect(res.body.data.integrations.find((i: { id: string }) => i.id === "database").status).toBe("CONNECTED");
  });

  it("renames the organization (admins only) and rejects an empty name", async () => {
    expect((await request(app).patch("/api/v1/settings").set("Authorization", OPERATOR).send({ organizationName: "X" })).status).toBe(403);
    expect((await request(app).patch("/api/v1/settings").set("Authorization", OWNER).send({ organizationName: " " })).status).toBe(400);
    const ok = await request(app).patch("/api/v1/settings").set("Authorization", OWNER).send({ organizationName: "Renamed Studio" });
    expect(ok.status).toBe(200);
    expect(ok.body.data.organization.name).toBe("Renamed Studio");
  });
});

describe("team invitations", () => {
  it("invite → link → accept → sign in; the link works once and invited members cannot sign in", async () => {
    const email = `new-${stamp}@example.test`;
    const inv = await request(app).post("/api/v1/teams/invite").set("Authorization", OWNER).send({ email, name: "New Person", role: "Operator" });
    expect(inv.status).toBe(201);
    expect(inv.body.data.status).toBe("Invited");
    const inviteToken: string = inv.body.data.inviteToken;
    expect(inviteToken.length).toBeGreaterThan(30);

    // The token is not exposed when listing members.
    const list = await request(app).get("/api/v1/teams/members").set("Authorization", OWNER);
    expect(JSON.stringify(list.body)).not.toContain(inviteToken);

    // No password yet: signing in is refused.
    const early = await request(app).post("/api/v1/auth/login").send({ email, password: "whatever123" });
    expect(early.status).toBe(401);

    const info = await request(app).get(`/api/v1/auth/invite/${inviteToken}`);
    expect(info.status).toBe(200);
    expect(info.body.data).toMatchObject({ email, organizationName: "Renamed Studio", role: "Operator" });

    expect((await request(app).post("/api/v1/auth/accept-invite").send({ token: inviteToken, password: "short" })).status).toBe(400);
    const accepted = await request(app).post("/api/v1/auth/accept-invite").send({ token: inviteToken, password: "a-long-passphrase" });
    expect(accepted.status).toBe(200);

    const again = await request(app).post("/api/v1/auth/accept-invite").send({ token: inviteToken, password: "another-passphrase" });
    expect(again.status).toBe(404);

    const login = await request(app).post("/api/v1/auth/login").send({ email, password: "a-long-passphrase" });
    expect(login.status).toBe(200);
  });

  it("renewing a link invalidates the old one; existing emails are refused", async () => {
    const email = `renew-${stamp}@example.test`;
    const inv = await request(app).post("/api/v1/teams/invite").set("Authorization", OWNER).send({ email, name: "Renew", role: "Developer" });
    const first = inv.body.data.inviteToken;
    const renewed = await request(app).post(`/api/v1/teams/members/${inv.body.data.id}/invite-link`).set("Authorization", OWNER);
    expect(renewed.status).toBe(200);
    expect((await request(app).get(`/api/v1/auth/invite/${first}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/auth/invite/${renewed.body.data.inviteToken}`)).status).toBe(200);

    const dup = await request(app).post("/api/v1/teams/invite").set("Authorization", OWNER).send({ email, name: "Dup", role: "Operator" });
    expect(dup.status).toBe(409);
    expect((await request(app).post("/api/v1/teams/invite").set("Authorization", OPERATOR).send({ email: `x${email}`, name: "X" })).status).toBe(403);
  });
});
