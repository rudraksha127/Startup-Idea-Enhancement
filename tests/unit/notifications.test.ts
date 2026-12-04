// @vitest-environment node
import { describe, it, expect } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { getDb } from "../../backend/src/infrastructure/persistence/sql/database.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { DISCOVERY_SOURCE } from "../../backend/src/modules/discovery/time.js";

let n = 0;
async function makeOrg() {
  const orgId = `org_nt_${Date.now()}_${++n}_${Math.random().toString(36).slice(2, 6)}`;
  await OrganizationsRepository.create({ orgId, name: "Notify Org", slug: orgId, plan: "free", credits: 0 });
  const auth = `Bearer ${jwt.sign({ userId: `u_${orgId}`, email: "founder@agencyos.io", name: "Founder", role: "Founder", organizationId: orgId }, ENV.JWT_SECRET, { expiresIn: "1h" })}`;
  return { orgId, auth };
}

describe("Notifications feed", () => {
  it("is empty for a new workspace and requires sign-in", async () => {
    expect((await request(app).get("/api/v1/notifications")).status).toBe(401);
    const { auth } = await makeOrg();
    const res = await request(app).get("/api/v1/notifications").set("Authorization", auth);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ notifications: [], unreadCount: 0 });
  });

  it("lists pending approvals, today's discovered leads and overdue invoices from real records only", async () => {
    const { orgId, auth } = await makeOrg();
    const other = await makeOrg();
    const db = await getDb();
    const lead = await request(app).post("/api/v1/leads").set("Authorization", auth).send({ businessName: "Notify Dental", email: "info@notify.example" });
    expect(lead.status).toBe(201);
    const leadId = lead.body.lead.leadId;
    for (const [id, status] of [["msg_nt_1", "Pending_Approval"], ["msg_nt_2", "Pending_Approval"], ["msg_nt_3", "Draft"]]) {
      await db.query(
        `insert into public.outreach_messages (message_id, lead_id, organization_id, channel, body, status, recipient)
         values ($1, $2, $3, 'Email', 'Hello', $4, 'info@notify.example')`,
        [`${id}_${orgId}`, leadId, orgId, status]
      );
    }
    await db.query(
      `insert into public.leads (lead_id, organization_id, business_name, source) values ($1, $2, 'Found Today', $3)`,
      [`lead_nt_${orgId}`, orgId, DISCOVERY_SOURCE]
    );
    const past = new Date(Date.now() - 3 * 86400_000).toISOString();
    const future = new Date(Date.now() + 3 * 86400_000).toISOString();
    for (const [id, status, due] of [["inv_a", "Pending", past], ["inv_b", "Pending", future], ["inv_c", "Paid", past]]) {
      await db.query(
        `insert into public.invoices (invoice_id, organization_id, client_id, amount, currency, status, due_date)
         values ($1, $2, 'c1', 1000, 'INR', $3, $4)`,
        [`${id}_${orgId}`, orgId, status, due]
      );
    }

    const res = await request(app).get("/api/v1/notifications").set("Authorization", auth);
    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.notifications.map((x: { id: string }) => [x.id, x]));
    expect(Object.keys(byId).sort()).toEqual(["invoices-overdue", "leads-new-today", "outreach-pending"]);
    expect(byId["outreach-pending"].detail).toBe("2 messages are waiting for your approval.");
    expect(byId["leads-new-today"].detail).toBe("Daily discovery added 1 lead today.");
    expect(byId["invoices-overdue"].detail).toBe("1 invoice is past the due date and unpaid.");
    expect(byId["invoices-overdue"].href).toBe("/billing");
    expect(res.body.unreadCount).toBe(3);

    // Another workspace sees none of it.
    const theirs = await request(app).get("/api/v1/notifications").set("Authorization", other.auth);
    expect(theirs.body.notifications).toEqual([]);
  });
});
