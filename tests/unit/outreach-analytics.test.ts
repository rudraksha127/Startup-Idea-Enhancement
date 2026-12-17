// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { getDb } from "../../backend/src/infrastructure/persistence/sql/database.js";
import { OPT_OUT_PATTERN, renderPlaceholders } from "../../backend/src/modules/outreach/outreach.service.js";

const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const ORG = `org_out_${stamp}`;
const OTHER = `org_out_b_${stamp}`;
const token = (role: string, org = ORG) =>
  `Bearer ${jwt.sign({ userId: `usr_${role}_${stamp}`, email: `${role}@x.io`, name: role, role, organizationId: org }, ENV.JWT_SECRET, { expiresIn: "1h" })}`;
const OWNER = token("Founder");
const OPERATOR = token("Operator");
const STRANGER = token("Founder", OTHER);

let leadId = "";
let noContactLeadId = "";

const draft = (body: Record<string, unknown>, who = OPERATOR) => request(app).post("/api/v1/outreach/messages").set("Authorization", who).send(body);
const step = (id: string, action: string, who = OWNER, body: Record<string, unknown> = {}) =>
  request(app).post(`/api/v1/outreach/messages/${id}/${action}`).set("Authorization", who).send(body);

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG, name: "Outreach Studio", slug: ORG, plan: "free", credits: 1 });
  await OrganizationsRepository.create({ orgId: OTHER, name: "Other", slug: OTHER, plan: "free", credits: 1 });
  const lead = await request(app)
    .post("/api/v1/leads")
    .set("Authorization", OWNER)
    .send({ businessName: "Sharma Dental", email: "Owner@SharmaDental.in", phone: "98765 43210", city: "Indore", category: "Dentist" });
  expect(lead.status).toBe(201);
  leadId = lead.body.lead.leadId;
  const bare = await request(app).post("/api/v1/leads").set("Authorization", OWNER).send({ businessName: "No Contact Cafe" });
  noContactLeadId = bare.body.lead.leadId;
});

describe("outreach workflow", () => {
  it("drafts from a real lead, fills placeholders and takes the recipient from the lead", async () => {
    const res = await draft({ leadId, channel: "Email", subject: "Idea for {{business_name}}", body: "Hi {{contact_name}}, about {{business_name}} in {{city}}." });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      status: "Draft",
      recipient: "owner@sharmadental.in",
      subject: "Idea for Sharma Dental",
      body: "Hi there, about Sharma Dental in Indore.",
      businessName: "Sharma Dental",
      approvedBy: null,
      sentAt: null,
    });
  });

  it("refuses drafts without a lead, without a recipient, or for another workspace's lead", async () => {
    expect((await draft({ leadId: "lead_missing", channel: "Email", body: "x" })).status).toBe(404);
    const none = await draft({ leadId: noContactLeadId, channel: "WhatsApp", body: "x" });
    expect(none.status).toBe(422);
    expect(none.body.code).toBe("NO_RECIPIENT");
    expect((await draft({ leadId, channel: "Email", body: "x" }, STRANGER)).status).toBe(404);
    expect((await draft({ leadId, channel: "Email", body: "" })).status).toBe(400);
  });

  it("goes draft → submitted → approved (owner only) → sent → replied, each step once", async () => {
    const id = (await draft({ leadId, channel: "WhatsApp", body: "Namaste {{business_name}}" })).body.data.id;
    expect((await draft({ leadId, channel: "WhatsApp", body: "x" })).body.data.recipient).toBe("+919876543210");

    // Cannot skip approval.
    expect((await step(id, "mark-sent")).status).toBe(422);
    expect((await step(id, "approve")).status).toBe(422);

    expect((await step(id, "submit", OPERATOR)).body.data.status).toBe("Pending_Approval");
    // An operator cannot approve.
    expect((await step(id, "approve", OPERATOR)).status).toBe(403);
    const approved = await step(id, "approve");
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe("Approved");
    expect(approved.body.data.approvedBy).toBe(`usr_Founder_${stamp}`);
    // Approving twice is refused (conditional update).
    expect((await step(id, "approve")).status).toBe(422);

    // Text cannot change after approval.
    expect((await request(app).patch(`/api/v1/outreach/messages/${id}`).set("Authorization", OWNER).send({ body: "changed" })).status).toBe(422);

    // AgencyOS never sends.
    const send = await step(id, "send");
    expect(send.status).toBe(501);
    expect(send.body.code).toBe("SENDING_NOT_AVAILABLE");

    const sent = await step(id, "mark-sent", OPERATOR);
    expect(sent.body.data.status).toBe("Sent");
    expect(sent.body.data.sentAt).toBeTruthy();
    expect((await request(app).delete(`/api/v1/outreach/messages/${id}`).set("Authorization", OWNER)).status).toBe(422);

    const reply = await step(id, "reply", OPERATOR, { body: "Yes, call me tomorrow", intent: "POSITIVE_LEAD" });
    expect(reply.status).toBe(200);
    expect(reply.body.data).toMatchObject({ optOutDetected: false, suppressed: false });
    expect(reply.body.data.message.status).toBe("Replied");

    const replies = await request(app).get("/api/v1/outreach/replies").set("Authorization", OWNER);
    expect(replies.body.data[0]).toMatchObject({ messageId: id, intent: "POSITIVE_LEAD", sentiment: "Positive", businessName: "Sharma Dental" });

    const audit = await (await getDb()).query<{ action: string }>(
      "select action from public.audit_logs where organization_id = $1 and resource = $2 order by created_at",
      [ORG, `outreach_message:${id}`]
    );
    expect(audit.rows.map((r) => r.action)).toEqual(["outreach.approved", "outreach.sent"]);
  });

  it("rejects with a reason, and editing a rejected message returns it to draft", async () => {
    const id = (await draft({ leadId, channel: "Email", subject: "S", body: "B" })).body.data.id;
    await step(id, "submit", OPERATOR);
    expect((await step(id, "reject", OWNER, {})).status).toBe(400);
    const rejected = await step(id, "reject", OWNER, { reason: "Too pushy" });
    expect(rejected.body.data).toMatchObject({ status: "Rejected", rejectedReason: "Too pushy" });
    const edited = await request(app).patch(`/api/v1/outreach/messages/${id}`).set("Authorization", OPERATOR).send({ body: "Softer" });
    expect(edited.body.data).toMatchObject({ status: "Draft", body: "Softer", rejectedReason: null });
    expect((await request(app).delete(`/api/v1/outreach/messages/${id}`).set("Authorization", OPERATOR)).status).toBe(200);
  });

  it("keeps messages inside their workspace", async () => {
    const id = (await draft({ leadId, channel: "Email", body: "B" })).body.data.id;
    expect((await request(app).get(`/api/v1/outreach/messages/${id}`).set("Authorization", STRANGER)).status).toBe(404);
    expect((await step(id, "submit", STRANGER)).status).toBe(404);
    const theirs = await request(app).get("/api/v1/outreach/messages").set("Authorization", STRANGER);
    expect(theirs.body.messages).toEqual([]);
  });
});

describe("opt-out (suppression) list", () => {
  it("blocks every forward step for a listed contact, normalising emails and phones", async () => {
    const lead = await request(app).post("/api/v1/leads").set("Authorization", OWNER).send({ businessName: "Opt Out Optics", email: "hello@optout.in" });
    const id = (await draft({ leadId: lead.body.lead.leadId, channel: "Email", body: "B" })).body.data.id;
    await step(id, "submit", OPERATOR);

    const add = await request(app).post("/api/v1/outreach/suppressions").set("Authorization", OPERATOR).send({ value: " HELLO@OptOut.in ", reason: "Asked by phone" });
    expect(add.status).toBe(201);
    expect(add.body.data.entry).toEqual({ kind: "email", value: "hello@optout.in" });
    // Adding again is not an error.
    expect((await request(app).post("/api/v1/outreach/suppressions").set("Authorization", OPERATOR).send({ value: "hello@optout.in" })).status).toBe(200);

    const blocked = await step(id, "approve");
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("SUPPRESSED");
    const listed = await request(app).get("/api/v1/outreach/messages?status=Pending_Approval").set("Authorization", OWNER);
    expect(listed.body.messages.find((m: { id: string }) => m.id === id).suppressed).toBe(true);
    expect((await draft({ leadId: lead.body.lead.leadId, channel: "Email", body: "again" })).status).toBe(409);

    // Phone numbers are normalised the same way as lead dedupe keys.
    const phone = await request(app).post("/api/v1/outreach/suppressions").set("Authorization", OWNER).send({ value: "098765 43210" });
    expect(phone.body.data.entry).toEqual({ kind: "phone", value: "+919876543210" });
    expect((await draft({ leadId, channel: "WhatsApp", body: "x" })).status).toBe(409);
    expect((await request(app).post("/api/v1/outreach/suppressions").set("Authorization", OWNER).send({ value: "abc" })).status).toBe(400);

    // Only an owner/admin can take someone off the list.
    const list = await request(app).get("/api/v1/outreach/suppressions").set("Authorization", OWNER);
    const entry = list.body.data.find((s: { value: string }) => s.value === "+919876543210");
    expect((await request(app).delete(`/api/v1/outreach/suppressions/${entry.id}`).set("Authorization", OPERATOR)).status).toBe(403);
    expect((await request(app).delete(`/api/v1/outreach/suppressions/${entry.id}`).set("Authorization", OWNER)).status).toBe(200);
    expect((await draft({ leadId, channel: "WhatsApp", body: "x" })).status).toBe(201);
  });

  it("a reply asking to stop suppresses the sender even if the box was not ticked", async () => {
    const lead = await request(app).post("/api/v1/leads").set("Authorization", OWNER).send({ businessName: "Stop Shop", email: "stop@shop.in" });
    const id = (await draft({ leadId: lead.body.lead.leadId, channel: "Email", body: "Hello" })).body.data.id;
    await step(id, "submit");
    await step(id, "approve");
    await step(id, "mark-sent");
    const reply = await step(id, "reply", OPERATOR, { body: "Please remove me from your list.", intent: "INFORMATION_REQUEST" });
    expect(reply.body.data).toMatchObject({ optOutDetected: true, suppressed: true });
    const list = await request(app).get("/api/v1/outreach/suppressions").set("Authorization", OWNER);
    expect(list.body.data.find((s: { value: string }) => s.value === "stop@shop.in")).toMatchObject({ source: "reply" });
  });

  it("detects opt-out wording deterministically", () => {
    for (const t of ["unsubscribe", "Please STOP messaging me", "opt out", "Don't contact us again", "stop"]) expect(OPT_OUT_PATTERN.test(t)).toBe(true);
    for (const t of ["Can you send prices?", "We are interested", "Call me tomorrow"]) expect(OPT_OUT_PATTERN.test(t)).toBe(false);
  });

  it("leaves unknown placeholders blank", () => {
    expect(renderPlaceholders("{{business_name}} {{nope}}!", { businessName: "X" } as never)).toBe("X !");
  });
});

describe("analytics", () => {
  it("computes from stored rows, with null rates when there is nothing to divide", async () => {
    const empty = await request(app).get("/api/v1/analytics/overview?range=30d").set("Authorization", STRANGER);
    expect(empty.status).toBe(200);
    expect(empty.body.data.kpis).toMatchObject({ totalLeads: 0, winRate: null, replyRate: null, messagesSent: 0 });
    expect(empty.body.data.revenue).toMatchObject({ paid: [], outstanding: [], monthly: [], chartCurrency: null });
    expect(JSON.stringify(empty.body.data)).not.toMatch(/mrr|arr/i);

    const res = await request(app).get("/api/v1/analytics/overview?range=all").set("Authorization", OWNER);
    const d = res.body.data;
    expect(d.range).toBe("all");
    expect(d.kpis.totalLeads).toBe(4);
    expect(d.outreach.sent).toBe(2);
    expect(d.outreach.replied).toBe(2);
    expect(d.kpis.replyRate).toBe(100);
    expect(d.outreach.positiveReplies).toBe(1);
    expect(d.outreach.optOuts).toBe(2);
    expect(d.channelPerformance).toEqual(
      expect.arrayContaining([
        { channel: "WhatsApp", sent: 1, replied: 1, replyRate: 100 },
        { channel: "Email", sent: 1, replied: 1, replyRate: 100 },
      ])
    );
    expect(d.funnel[0]).toEqual({ stage: "Prospect", count: 4, percentage: 100 });
    expect(d.cities).toEqual(expect.arrayContaining([{ name: "Indore", n: 1 }]));

    // An unknown range falls back to 30 days rather than erroring.
    expect((await request(app).get("/api/v1/analytics/overview?range=bogus").set("Authorization", OWNER)).body.data.range).toBe("30d");
  });

  it("allows founder/admin bulk approval of Pending_Approval outreach in an isolated workspace", async () => {
    const bulkOrg = `org_bulk_${stamp}`;
    await OrganizationsRepository.create({ orgId: bulkOrg, name: "Bulk Org", slug: bulkOrg, plan: "free", credits: 1 });
    const bulkOwner = token("Founder", bulkOrg);
    const bulkOp = token("Operator", bulkOrg);
    const bulkLead = await request(app)
      .post("/api/v1/leads")
      .set("Authorization", bulkOwner)
      .send({ businessName: "Bulk Ready Clinic", email: "hello@bulkclinic.in" });
    const msgId = (
      await draft({ leadId: bulkLead.body.lead.leadId, channel: "Email", subject: "Hi", body: "Ready" }, bulkOp)
    ).body.data.id;
    await step(msgId, "submit", bulkOp);

    expect((await request(app).post("/api/v1/outreach/bulk-approve").set("Authorization", bulkOp).send({})).status).toBe(403);
    const ok = await request(app).post("/api/v1/outreach/bulk-approve").set("Authorization", bulkOwner).send({ limit: 50 });
    expect(ok.status).toBe(200);
    expect(ok.body.data.approved).toBe(1);
  });
});
