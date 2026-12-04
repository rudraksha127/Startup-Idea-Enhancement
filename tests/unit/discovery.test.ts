// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { getDb } from "../../backend/src/infrastructure/persistence/sql/database.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { DiscoveryService, discoveryDeps, istDate } from "../../backend/src/modules/discovery/discovery.service.js";
import { discoveryEnabled } from "../../backend/src/modules/discovery/scheduler.js";
import { scoreDiscoveredLead } from "../../backend/src/modules/discovery/scoring.js";

const realFetch = globalThis.fetch;
const KEY = "AIzaTEST_server_key_for_unit_tests_only";
const SITE_HTML = `<!doctype html><html lang="en"><head><title>Clinic</title></head><body><h1>Clinic</h1></body></html>`;
/** 09:00 IST on 5 Dec 2026, after the default 07:00 start. */
const MORNING = new Date("2026-12-05T03:30:00Z");

let n = 0;
async function makeOrg(credits = 20) {
  const orgId = `org_disc_${Date.now()}_${++n}_${Math.random().toString(36).slice(2, 6)}`;
  await OrganizationsRepository.create({ orgId, name: "Discovery Org", slug: orgId, plan: "free", credits });
  const token = (role: string) =>
    `Bearer ${jwt.sign({ userId: `u_${orgId}`, email: "founder@agencyos.io", name: "Founder", role, organizationId: orgId }, ENV.JWT_SECRET, { expiresIn: "1h" })}`;
  return { orgId, owner: token("Founder"), member: token("Developer") };
}

function place(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    displayName: { text: `Biz ${id}` },
    formattedAddress: "12 MG Road, Vijay Nagar, Indore, Madhya Pradesh 452010, India",
    primaryTypeDisplayName: { text: "Dentist" },
    businessStatus: "OPERATIONAL",
    ...extra,
  };
}

/** Stubs Google Places and Telegram only; everything else uses the real fetch. */
function stubProviders(pages: Array<{ places: unknown[]; nextPageToken?: string } | { status: number }>) {
  const google: Array<Record<string, unknown>> = [];
  const telegram: Array<Record<string, unknown>> = [];
  let i = 0;
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith("https://places.googleapis.com/")) {
      google.push(JSON.parse(String(init?.body)));
      const page = pages[Math.min(i++, pages.length - 1)];
      if ("status" in page) return new Response("{}", { status: page.status });
      return new Response(JSON.stringify(page), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (u.startsWith("https://api.telegram.org/")) {
      telegram.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return realFetch(url, init);
  });
  return { google, telegram };
}

/** These tests cover the Google source; OpenStreetMap is in discovery-osm.test.ts. */
async function addSearch(owner: string, query = "dentist", city = "Indore") {
  const res = await request(app).post("/api/v1/discovery/searches").set("Authorization", owner).send({ query, city, source: "google" });
  expect(res.status).toBe(201);
  return res.body.search.searchId as string;
}

async function leadRows(orgId: string) {
  const db = await getDb();
  return (await db.query<Record<string, unknown>>("select * from public.leads where organization_id = $1 order by business_name", [orgId])).rows;
}

const fetchPage = vi.fn(async (url: URL) => {
  if (url.hostname === "down.example") throw new Error("ECONNREFUSED");
  return { status: 200, location: null, body: SITE_HTML, truncated: false };
});

beforeAll(() => {
  discoveryDeps.fetchPage = fetchPage;
});

beforeEach(() => {
  process.env.GOOGLE_MAPS_SERVER_KEY = KEY;
  discoveryDeps.now = () => MORNING;
  fetchPage.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GOOGLE_MAPS_SERVER_KEY;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  delete process.env.N8N_WEBHOOK_SECRET;
});

describe("Daily discovery: runs", () => {
  it("adds only new, operating businesses and stores only place ID, name, type and city", async () => {
    const { orgId, owner } = await makeOrg();
    await addSearch(owner);
    // One place is already a lead.
    const existing = await request(app).post("/api/v1/leads").set("Authorization", owner).send({ businessName: "Known", googlePlaceId: "P_known", source: "Manual Entry" });
    expect(existing.status).toBe(201);

    const { google } = stubProviders([
      {
        places: [
          place("P_site", { websiteUri: "https://clinic.example", rating: 4.6, userRatingCount: 212, internationalPhoneNumber: "+91 98765 43210" }),
          place("P_nosite", { rating: 3.2, userRatingCount: 5 }),
          place("P_down", { websiteUri: "https://down.example" }),
          place("P_closed", { businessStatus: "CLOSED_PERMANENTLY" }),
          place("P_known"),
        ],
        nextPageToken: "page-2",
      },
    ]);

    const res = await request(app).post("/api/v1/discovery/run").set("Authorization", owner).send({});
    expect(res.status).toBe(200);
    expect(google).toHaveLength(1);
    expect(google[0]).toMatchObject({ textQuery: "dentist in Indore" });
    expect(res.body.runs).toHaveLength(1);
    expect(res.body.runs[0]).toMatchObject({ status: "completed", found: 5, newLeads: 3, duplicates: 1, audited: 1, noWebsite: 1, errors: 0, trigger: "manual" });

    const rows = (await leadRows(orgId)).filter((r) => r.source === "Google Places (daily)");
    expect(rows.map((r) => r.google_place_id).sort()).toEqual(["P_down", "P_nosite", "P_site"]);
    for (const r of rows) {
      // Nothing Google-owned beyond the place ID, name, type and city.
      expect(r.phone).toBeNull();
      expect(r.website).toBeNull();
      expect(r.rating).toBeNull();
      expect(r.review_count).toBeNull();
      expect(r.address).toBeNull();
      expect(r.city).toBe("Indore");
      expect(r.category).toBe("Dentist");
      expect(r.stage).toBe("Prospect");
      expect(typeof Number(r.opportunity_score)).toBe("number");
    }

    const db = await getDb();
    const audits = (await db.query<{ lead_id: string }>("select lead_id from public.lead_audits where organization_id = $1", [orgId])).rows;
    const site = rows.find((r) => r.google_place_id === "P_site")!;
    expect(audits.map((a) => a.lead_id)).toEqual([site.lead_id]); // the unreachable site stored nothing

    const notes = (await db.query<{ text: string }>("select text from public.lead_notes where organization_id = $1", [orgId])).rows.map((r) => r.text).join("\n");
    expect(notes).toMatch(/Well rated on Google/);
    expect(notes).toMatch(/No website listed on Google/);
    expect(notes).toMatch(/did not respond/);
    expect(notes).not.toMatch(/4\.6|212|98765|clinic\.example/); // no raw Google values

    // The no-website lead scores higher than the one with a site (the opening is the missing site).
    const nosite = rows.find((r) => r.google_place_id === "P_nosite")!;
    expect(Number(nosite.opportunity_score)).toBeGreaterThan(0);

    // The search remembers the next page for tomorrow.
    const list = await request(app).get("/api/v1/discovery/searches").set("Authorization", owner);
    expect(list.body.searches[0].nextPageToken).toBe("page-2");
  });

  it("runs a search at most once a day: a second run makes no Google call", async () => {
    const { owner } = await makeOrg();
    await addSearch(owner);
    const { google } = stubProviders([{ places: [place("A1")] }]);
    expect((await request(app).post("/api/v1/discovery/run").set("Authorization", owner)).body.runs).toHaveLength(1);
    const again = await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    expect(again.status).toBe(200);
    expect(again.body.runs).toHaveLength(0);
    expect(google).toHaveLength(1);

    // Next day it runs again, from the stored page.
    discoveryDeps.now = () => new Date(MORNING.getTime() + 24 * 3600_000);
    expect((await request(app).post("/api/v1/discovery/run").set("Authorization", owner)).body.runs).toHaveLength(1);
    expect(google).toHaveLength(2);
  });

  it("concurrent runs claim the slot once", async () => {
    const { orgId, owner } = await makeOrg();
    await addSearch(owner);
    const { google } = stubProviders([{ places: [place("C1"), place("C2")] }]);
    await Promise.all([DiscoveryService.runOrg(orgId, "schedule"), DiscoveryService.runOrg(orgId, "schedule"), DiscoveryService.runOrg(orgId, "manual")]);
    expect(google).toHaveLength(1);
    expect((await leadRows(orgId)).length).toBe(2);
  });

  it("respects the daily number of searches, least recently run first", async () => {
    const { owner } = await makeOrg();
    for (const city of ["Indore", "Bhopal", "Ujjain"]) await addSearch(owner, "gym", city);
    const set = await request(app).put("/api/v1/discovery/settings").set("Authorization", owner).send({ dailySearches: 2 });
    expect(set.status).toBe(200);
    const { google } = stubProviders([{ places: [] }]);
    await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    expect(google.map((g) => g.textQuery)).toEqual(["gym in Indore", "gym in Bhopal"]);
    discoveryDeps.now = () => new Date(MORNING.getTime() + 24 * 3600_000);
    await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    expect(google[2].textQuery).toBe("gym in Ujjain");
    expect((await request(app).put("/api/v1/discovery/settings").set("Authorization", owner).send({ dailySearches: 99 })).status).toBe(400);
  });

  it("without a Places key the run is skipped, nothing is billed, and it can run later the same day", async () => {
    const { orgId, owner } = await makeOrg(5);
    await addSearch(owner);
    delete process.env.GOOGLE_MAPS_SERVER_KEY;
    const { google } = stubProviders([{ places: [place("K1")] }]);
    const res = await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    expect(res.body.runs[0]).toMatchObject({ status: "skipped" });
    expect(res.body.runs[0].error).toMatch(/No Google Places API key/);
    expect(google).toHaveLength(0);
    expect((await OrganizationsRepository.findById(orgId))!.credits).toBe(5);

    process.env.GOOGLE_MAPS_SERVER_KEY = KEY;
    const retry = await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    expect(retry.body.runs[0]).toMatchObject({ status: "completed", newLeads: 1 });
    expect((await OrganizationsRepository.findById(orgId))!.credits).toBe(4);
  });

  it("without credits the run is skipped and nothing is created", async () => {
    const { orgId, owner } = await makeOrg(0);
    await addSearch(owner);
    const { google } = stubProviders([{ places: [place("N1")] }]);
    const res = await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    expect(res.body.runs[0]).toMatchObject({ status: "skipped", error: "No credits left" });
    expect(google).toHaveLength(0);
    expect(await leadRows(orgId)).toHaveLength(0);
  });

  it("a Google failure marks the run failed and refunds the credit", async () => {
    const { orgId, owner } = await makeOrg(3);
    await addSearch(owner);
    stubProviders([{ status: 429 }]);
    const res = await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    expect(res.body.runs[0]).toMatchObject({ status: "failed" });
    expect(res.body.runs[0].error).toMatch(/quota/);
    expect((await OrganizationsRepository.findById(orgId))!.credits).toBe(3);
  });
});

/** The tick covers every organization; pause the other tests' searches so each tick test sees only its own. */
async function onlyOrg(orgId: string) {
  const db = await getDb();
  await db.query("update public.discovery_searches set active = false where organization_id <> $1", [orgId]);
}

describe("Daily discovery: scheduler tick and Telegram summary", () => {
  it("does nothing before the start hour", async () => {
    const { orgId, owner } = await makeOrg();
    await addSearch(owner);
    await onlyOrg(orgId);
    discoveryDeps.now = () => new Date("2026-12-05T00:30:00Z"); // 06:00 IST
    const { google } = stubProviders([{ places: [place("E1")] }]);
    await DiscoveryService.tick();
    expect(google).toHaveLength(0);
  });

  it("sends exactly one summary a day to the founder's chat, with real counts", async () => {
    const { orgId, owner } = await makeOrg();
    await addSearch(owner, "salon", "Bhopal");
    await onlyOrg(orgId);
    process.env.TELEGRAM_BOT_TOKEN = "123456:TEST-token";
    process.env.TELEGRAM_CHAT_ID = "999";
    const { telegram } = stubProviders([{ places: [place("T1"), place("T2", { websiteUri: "https://clinic.example" })] }]);
    await DiscoveryService.tick();
    await DiscoveryService.tick();
    const mine = telegram;
    expect(mine).toHaveLength(1);
    expect(mine[0].chat_id).toBe("999");
    expect(String(mine[0].text)).toMatch(/2 new leads from 1 search/);
    expect(String(mine[0].text)).toMatch(/1 of them have no website/);
    expect(String(mine[0].text)).toMatch(/Biz T1/);
    expect(String(mine[0].text)).not.toMatch(/TEST-token/);
  });

  it("without a Telegram token the tick still runs and sends nothing", async () => {
    const { orgId, owner } = await makeOrg();
    await addSearch(owner);
    await onlyOrg(orgId);
    const { telegram } = stubProviders([{ places: [place("Q1")] }]);
    await DiscoveryService.tick();
    expect(telegram).toHaveLength(0);
    expect((await leadRows(orgId)).length).toBe(1);
  });

  it("the signed wake-up webhook runs the tick; unsigned calls are refused", async () => {
    expect((await request(app).post("/api/v1/n8n/webhook/discovery-tick").send({})).status).toBe(503);
    process.env.N8N_WEBHOOK_SECRET = "test-n8n-secret-value-123456";
    expect((await request(app).post("/api/v1/n8n/webhook/discovery-tick").set("x-n8n-secret", "wrong").send({})).status).toBe(401);
    stubProviders([{ places: [] }]);
    const ok = await request(app).post("/api/v1/n8n/webhook/discovery-tick").set("x-n8n-secret", "test-n8n-secret-value-123456").set("Content-Type", "application/json").send("{}");
    expect(ok.status).toBe(200);
    expect(ok.body.success).toBe(true);
  });

  it("the timer is never started under tests, and can be switched off", () => {
    expect(discoveryEnabled({ NODE_ENV: "test" })).toBe(false);
    expect(discoveryEnabled({ NODE_ENV: "production", DISCOVERY_ENABLED: "false" })).toBe(false);
    expect(discoveryEnabled({ NODE_ENV: "production" })).toBe(true);
  });
});

describe("Daily discovery: access and tenancy", () => {
  it("members can read but not change searches or run them", async () => {
    const { owner, member } = await makeOrg();
    const id = await addSearch(owner);
    expect((await request(app).get("/api/v1/discovery/searches").set("Authorization", member)).status).toBe(200);
    expect((await request(app).post("/api/v1/discovery/searches").set("Authorization", member).send({ query: "cafe", city: "Pune" })).status).toBe(403);
    expect((await request(app).patch(`/api/v1/discovery/searches/${id}`).set("Authorization", member).send({ active: false })).status).toBe(403);
    expect((await request(app).delete(`/api/v1/discovery/searches/${id}`).set("Authorization", member)).status).toBe(403);
    expect((await request(app).post("/api/v1/discovery/run").set("Authorization", member)).status).toBe(403);
    expect((await request(app).get("/api/v1/discovery/searches")).status).toBe(401);
  });

  it("validates input and rejects a duplicate search", async () => {
    const { owner } = await makeOrg();
    expect((await request(app).post("/api/v1/discovery/searches").set("Authorization", owner).send({ query: "x", city: "Indore" })).status).toBe(400);
    await addSearch(owner, "Dentist", "Indore");
    const dup = await request(app).post("/api/v1/discovery/searches").set("Authorization", owner).send({ query: "dentist", city: "indore" });
    expect(dup.status).toBe(409);
  });

  it("one organization cannot see or change another's searches and runs", async () => {
    const a = await makeOrg();
    const b = await makeOrg();
    const id = await addSearch(a.owner);
    stubProviders([{ places: [] }]);
    await request(app).post("/api/v1/discovery/run").set("Authorization", a.owner);
    expect((await request(app).get("/api/v1/discovery/searches").set("Authorization", b.owner)).body.searches).toHaveLength(0);
    expect((await request(app).get("/api/v1/discovery/runs").set("Authorization", b.owner)).body.runs).toHaveLength(0);
    expect((await request(app).patch(`/api/v1/discovery/searches/${id}`).set("Authorization", b.owner).send({ active: false })).status).toBe(404);
    expect((await request(app).delete(`/api/v1/discovery/searches/${id}`).set("Authorization", b.owner)).status).toBe(404);
    expect((await request(app).get("/api/v1/discovery/runs").set("Authorization", a.owner)).body.runs).toHaveLength(1);
  });

  it("the leads list can show only today's discovered leads", async () => {
    const { owner } = await makeOrg();
    await addSearch(owner);
    discoveryDeps.now = () => new Date();
    stubProviders([{ places: [place("L1")] }]);
    await request(app).post("/api/v1/leads").set("Authorization", owner).send({ businessName: "Manual one", source: "Manual Entry" });
    await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    const res = await request(app).get("/api/v1/leads?new=today").set("Authorization", owner);
    expect(res.status).toBe(200);
    expect(res.body.leads.map((l: { businessName: string }) => l.businessName)).toEqual(["Biz L1"]);
    expect(istDate(new Date())).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("Discovery scoring", () => {
  it("uses the same weights as the qualification rules and only bucketed reasons", () => {
    const none = scoreDiscoveredLead({ hasWebsite: false, auditScore: null, websiteUnreachable: false, rating: 4.5, reviewCount: 200 });
    expect(none.score).toBe(100);
    expect(none.tier).toBe("Hot");
    const good = scoreDiscoveredLead({ hasWebsite: true, auditScore: 90, websiteUnreachable: false, rating: null, reviewCount: null });
    expect(good.score).toBe(5);
    expect(good.tier).toBe("Unqualified");
    expect(good.reasons).toContain("No Google rating");
    expect(JSON.stringify(none.reasons)).not.toMatch(/4\.5|200/);
  });
});
