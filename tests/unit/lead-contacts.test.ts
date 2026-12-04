// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { getDb } from "../../backend/src/infrastructure/persistence/sql/database.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { extractContacts, findContactPage } from "../../backend/src/modules/contacts/extract.js";
import { ContactsService, contactsDeps } from "../../backend/src/modules/contacts/contacts.service.js";
import { DiscoveryService, discoveryDeps } from "../../backend/src/modules/discovery/discovery.service.js";
import { overpassDeps } from "../../backend/src/integrations/overpass.js";
import type { SafeFetchResult } from "../../backend/src/modules/leads/safe-fetch.js";

let n = 0;
async function makeOrg() {
  const orgId = `org_ct_${Date.now()}_${++n}_${Math.random().toString(36).slice(2, 6)}`;
  await OrganizationsRepository.create({ orgId, name: "Contacts Org", slug: orgId, plan: "free", credits: 20 });
  const owner = `Bearer ${jwt.sign({ userId: `u_${orgId}`, email: "founder@agencyos.io", name: "Founder", role: "Founder", organizationId: orgId }, ENV.JWT_SECRET, { expiresIn: "1h" })}`;
  return { orgId, owner };
}

async function addLead(owner: string, body: Record<string, unknown>) {
  const res = await request(app).post("/api/v1/leads").set("Authorization", owner).send(body);
  expect(res.status).toBe(201);
  return res.body.lead.leadId as string;
}

/** A tiny fake web: URL → page. Unknown URLs fail like an unreachable host. */
function site(pages: Record<string, string | { status: number; location?: string }>) {
  const calls: string[] = [];
  const fetchPage = vi.fn(async (url: URL): Promise<SafeFetchResult> => {
    calls.push(url.toString());
    const page = pages[url.toString()];
    if (page === undefined) throw new Error("ECONNREFUSED");
    if (typeof page === "string") return { status: 200, location: null, body: page, truncated: false };
    return { status: page.status, location: page.location ?? null, body: "", truncated: false };
  });
  contactsDeps.fetchPage = fetchPage;
  return { calls, fetchPage };
}

const HOME = `<!doctype html><html><head><title>Smile Dental</title>
<script>var support = "noreply@sentry.io"; var x = "9999999999";</script></head>
<body><header><a href="/contact-us">Contact us</a> <a href="https://facebook.com/contact">FB</a></header>
<p>Write to <a href="mailto:Info@SmileDental.example?subject=Hi">Info@SmileDental.example</a></p>
<img src="logo@2x.png"> <p>Template: you@example.com</p>
<a href="https://wa.me/919826011111">WhatsApp us</a>
</body></html>`;
const CONTACT = `<html><body><h1>Contact</h1>
<p>Call <a href="tel:+91-731-4000000">0731 4000000</a> or 98260 22222.</p>
<p>Dr. Mehta: dr.mehta@smiledental.example</p>
<p>Obfuscated: owner [at] smiledental [dot] example</p>
</body></html>`;

afterEach(() => {
  delete contactsDeps.fetchPage;
  vi.unstubAllGlobals();
});

describe("Contact extraction (pure)", () => {
  it("reads mailto, tel and WhatsApp links and written-out emails and Indian phone numbers; nothing guessed", () => {
    const home = extractContacts(HOME);
    expect(home.map((c) => [c.kind, c.value])).toEqual([
      ["email", "info@smiledental.example"],
      ["phone", "+919826011111"],
    ]);
    expect(home[0].roleAddress).toBe(true);
    expect(home[1].whatsapp).toBe(true);

    const contact = extractContacts(CONTACT);
    // tel: link first, then written-out text; "0731 4000000" in text alone is not read (no +91).
    expect(contact.map((c) => c.value)).toEqual(["+917314000000", "dr.mehta@smiledental.example", "+919826022222"]);
    expect(contact.find((c) => c.value === "dr.mehta@smiledental.example")?.roleAddress).toBe(false);
    expect(contact.some((c) => c.value.includes("owner"))).toBe(false);
  });

  it("ignores code, image file names, tool addresses, and caps the number per kind", () => {
    const html = `<script>a="x@sentry.io"</script><p>${Array.from({ length: 9 }, (_, i) => `sales${i}@shop.example`).join(" ")} icon@3x.png me@example.com</p>`;
    const found = extractContacts(html);
    expect(found).toHaveLength(5);
    expect(found.every((c) => c.value.endsWith("@shop.example"))).toBe(true);
    expect(extractContacts("<p>Order 1234567890, GST 22AAAAA0000A1Z5, pin 452010</p>")).toEqual([]);
    expect(extractContacts("<p>noreply@shop.example no-reply@shop.example do_not_reply@shop.example</p>")).toEqual([]);
    expect(extractContacts("<p>webmaster@shop.example</p>")[0].roleAddress).toBe(true);
  });

  it("finds a same-site contact page only", () => {
    const base = new URL("https://www.smiledental.example/");
    expect(findContactPage(HOME, base)?.toString()).toBe("https://www.smiledental.example/contact-us");
    expect(findContactPage(`<a href="https://other.example/contact">Contact</a>`, base)).toBeUndefined();
    expect(findContactPage(`<a href="mailto:a@b.example">Contact</a>`, base)).toBeUndefined();
    expect(findContactPage(`<a href="/about">About</a><a href="/get-in-touch">Write</a>`, base)?.pathname).toBe("/get-in-touch");
  });
});

describe("Finding contacts for a lead", () => {
  it("stores what the site publishes with its page and date, skips opted-out contacts, and fills empty lead fields", async () => {
    const { orgId, owner } = await makeOrg();
    const leadId = await addLead(owner, { businessName: "Smile Dental", website: "https://smiledental.example" });
    const sup = await request(app).post("/api/v1/outreach/suppressions").set("Authorization", owner).send({ value: "dr.mehta@smiledental.example", reason: "asked" });
    expect(sup.status).toBe(201);
    const { calls } = site({ "https://smiledental.example/": HOME, "https://smiledental.example/contact-us": CONTACT });

    const res = await request(app).post(`/api/v1/leads/${leadId}/contacts/find`).set("Authorization", owner);
    expect(res.status).toBe(200);
    expect(calls).toEqual(["https://smiledental.example/", "https://smiledental.example/contact-us"]);
    expect(res.body).toMatchObject({ reachable: true, added: 4, skippedOptedOut: 1 });
    expect(res.body.pagesChecked).toHaveLength(2);
    const values = res.body.contacts.map((c: { value: string }) => c.value).sort();
    expect(values).toEqual(["+917314000000", "+919826011111", "+919826022222", "info@smiledental.example"]);
    expect(values).not.toContain("dr.mehta@smiledental.example");
    const info = res.body.contacts.find((c: { value: string }) => c.value === "info@smiledental.example");
    expect(info).toMatchObject({ source: "business_website", sourceUrl: "https://smiledental.example/", roleAddress: true });
    const tel = res.body.contacts.find((c: { value: string }) => c.value === "+917314000000");
    expect(tel.sourceUrl).toBe("https://smiledental.example/contact-us");
    expect(res.body.filled).toEqual({ email: "info@smiledental.example", phone: "+919826011111" });

    const lead = (await request(app).get(`/api/v1/leads/${leadId}`).set("Authorization", owner)).body.lead;
    expect(lead.email).toBe("info@smiledental.example");
    expect(lead.phone).toBe("+919826011111");

    // Again: nothing new, nothing duplicated.
    const again = await request(app).post(`/api/v1/leads/${leadId}/contacts/find`).set("Authorization", owner);
    expect(again.body.added).toBe(0);
    expect(again.body.contacts).toHaveLength(4);
    expect(again.body.filled).toEqual({});
    const listed = await request(app).get(`/api/v1/leads/${leadId}/contacts`).set("Authorization", owner);
    expect(listed.body.contacts).toHaveLength(4);
    expect(listed.body.checkedAt).toBeTruthy();

    const db = await getDb();
    const rows = await db.query("select * from public.lead_contacts where organization_id = $1", [orgId]);
    expect(rows.rows).toHaveLength(4);
  });

  it("a lead without a website gets a clear 400; an unreachable site stores nothing", async () => {
    const { owner } = await makeOrg();
    const none = await addLead(owner, { businessName: "No Site" });
    const r1 = await request(app).post(`/api/v1/leads/${none}/contacts/find`).set("Authorization", owner);
    expect(r1.status).toBe(400);
    expect(r1.body.code ?? r1.body.error).toBeTruthy();

    const down = await addLead(owner, { businessName: "Down", website: "https://down.example" });
    site({});
    const r2 = await request(app).post(`/api/v1/leads/${down}/contacts/find`).set("Authorization", owner);
    expect(r2.status).toBe(200);
    expect(r2.body).toMatchObject({ reachable: false, added: 0, contacts: [], checkedAt: null });
  });

  it("does not follow a redirect to a private address or read another site's contact page", async () => {
    const { owner } = await makeOrg();
    const leadId = await addLead(owner, { businessName: "Redirector", website: "https://redir.example" });
    const { calls } = site({ "https://redir.example/": { status: 302, location: "http://127.0.0.1/admin" } });
    const res = await request(app).post(`/api/v1/leads/${leadId}/contacts/find`).set("Authorization", owner);
    expect(res.body.reachable).toBe(false);
    expect(calls).toEqual(["https://redir.example/"]);

    const other = await addLead(owner, { businessName: "Linker", website: "https://linker.example" });
    const s2 = site({ "https://linker.example/": `<a href="https://elsewhere.example/contact">Contact</a><a href="mailto:hello@linker.example">x</a>` });
    const res2 = await request(app).post(`/api/v1/leads/${other}/contacts/find`).set("Authorization", owner);
    expect(res2.body.added).toBe(1);
    expect(s2.calls).toEqual(["https://linker.example/"]);
  });

  it("a phone that already belongs to another lead is listed but not copied onto this lead", async () => {
    const { owner } = await makeOrg();
    await addLead(owner, { businessName: "First", phone: "+91 98260 33333" });
    const second = await addLead(owner, { businessName: "Second", website: "https://second.example" });
    site({ "https://second.example/": `<a href="tel:+919826033333">Call</a>` });
    const res = await request(app).post(`/api/v1/leads/${second}/contacts/find`).set("Authorization", owner);
    expect(res.status).toBe(200);
    expect(res.body.contacts).toHaveLength(1);
    expect(res.body.filled).toEqual({});
  });

  it("another organization cannot read or check this lead's contacts", async () => {
    const a = await makeOrg();
    const b = await makeOrg();
    const leadId = await addLead(a.owner, { businessName: "Private", website: "https://private.example" });
    expect((await request(app).get(`/api/v1/leads/${leadId}/contacts`).set("Authorization", b.owner)).status).toBe(404);
    expect((await request(app).post(`/api/v1/leads/${leadId}/contacts/find`).set("Authorization", b.owner)).status).toBe(404);
    expect((await request(app).get(`/api/v1/leads/${leadId}/contacts`)).status).toBe(401);
  });

  it("for a Google-found lead (website not stored) only the page path is recorded", async () => {
    const { orgId, owner } = await makeOrg();
    const leadId = await addLead(owner, { businessName: "From Google", googlePlaceId: "P_ct_1" });
    site({ "https://g.example/": `<a href="mailto:info@g.example">mail</a>` });
    const res = await ContactsService.enrichLead(leadId, orgId, { website: "https://g.example" });
    expect(res.contacts[0]).toMatchObject({ value: "info@g.example", sourceUrl: "/" });
    const lead = (await request(app).get(`/api/v1/leads/${leadId}`).set("Authorization", owner)).body.lead;
    expect(lead.website ?? null).toBeNull();
  });
});

describe("Daily discovery collects contacts", () => {
  const AREA = { type: "area", id: 3600001 };
  beforeEach(() => {
    discoveryDeps.now = () => new Date("2026-12-07T03:30:00Z");
  });
  afterEach(() => {
    delete discoveryDeps.fetchPage;
  });

  it("stores OpenStreetMap and website contacts with their source, never an opted-out one, and counts contactable leads", async () => {
    const { orgId, owner } = await makeOrg();
    await request(app).post("/api/v1/outreach/suppressions").set("Authorization", owner).send({ value: "stop@quiet.example" });
    expect((await request(app).post("/api/v1/discovery/searches").set("Authorization", owner).send({ query: "dentist", city: "Indore" })).status).toBe(201);
    overpassDeps.fetch = (async () =>
      new Response(
        JSON.stringify({
          elements: [
            AREA,
            { type: "node", id: 1, tags: { name: "Site Dental", amenity: "dentist", website: "https://sitedental.example" } },
            { type: "node", id: 2, tags: { name: "Quiet Dental", amenity: "dentist", email: "stop@quiet.example" } },
            { type: "node", id: 3, tags: { name: "Listed Dental", amenity: "dentist", phone: "+91 98260 44444" } },
          ],
        }),
        { status: 200 }
      )) as typeof fetch;
    discoveryDeps.fetchPage = async (url: URL) =>
      url.pathname === "/"
        ? { status: 200, location: null, body: `<title>x</title><h1>x</h1><a href="mailto:hello@sitedental.example">mail</a>`, truncated: false }
        : { status: 404, location: null, body: "", truncated: false };

    const result = await DiscoveryService.runOrg(orgId, "manual");
    expect(result.runs[0]).toMatchObject({ status: "completed", newLeads: 3, withContacts: 2 });

    const db = await getDb();
    const rows = (await db.query<Record<string, unknown>>(
      "select l.business_name, l.email, c.value, c.source, c.source_url from public.leads l left join public.lead_contacts c on c.lead_id = l.lead_id where l.organization_id = $1 order by l.business_name",
      [orgId]
    )).rows;
    expect(rows).toEqual([
      { business_name: "Listed Dental", email: null, value: "+919826044444", source: "openstreetmap", source_url: "https://www.openstreetmap.org/node/3" },
      { business_name: "Quiet Dental", email: null, value: null, source: null, source_url: null },
      { business_name: "Site Dental", email: "hello@sitedental.example", value: "hello@sitedental.example", source: "business_website", source_url: "https://sitedental.example/" },
    ]);
    const summary = await DiscoveryService.buildSummary(orgId, result.runDate);
    expect(summary).toMatch(/2 have a published email or phone number/);
  });
});
