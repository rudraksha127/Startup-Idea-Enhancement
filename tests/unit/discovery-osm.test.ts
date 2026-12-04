// @vitest-environment node
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { getDb } from "../../backend/src/infrastructure/persistence/sql/database.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { DiscoveryService, discoveryDeps, OSM_PER_RUN } from "../../backend/src/modules/discovery/discovery.service.js";
import { areaName, buildOverpassQuery, cleanQuery, overpassDeps, overpassEndpoints, parseOverpass, tagsFor } from "../../backend/src/integrations/overpass.js";

const SITE_HTML = `<!doctype html><html lang="en"><head><title>Clinic</title></head><body><h1>Clinic</h1></body></html>`;
/** 09:00 IST on 5 Dec 2026. */
const MORNING = new Date("2026-12-05T03:30:00Z");
const NEXT_MORNING = new Date("2026-12-06T03:30:00Z");
const AREA = { type: "area", id: 3600001 };

let n = 0;
async function makeOrg(credits = 20) {
  const orgId = `org_osm_${Date.now()}_${++n}_${Math.random().toString(36).slice(2, 6)}`;
  await OrganizationsRepository.create({ orgId, name: "OSM Org", slug: orgId, plan: "free", credits });
  const owner = `Bearer ${jwt.sign({ userId: `u_${orgId}`, email: "founder@agencyos.io", name: "Founder", role: "Founder", organizationId: orgId }, ENV.JWT_SECRET, { expiresIn: "1h" })}`;
  return { orgId, owner };
}

function node(id: number, tags: Record<string, string>) {
  return { type: "node", id, tags };
}

/** Stubs the Overpass server only; records each query sent. */
function stubOverpass(answers: Array<{ elements: unknown[] } | { status: number }>, servers: string[] = []) {
  const queries: string[] = [];
  let i = 0;
  overpassDeps.fetch = (async (url: string | URL, init?: RequestInit) => {
    servers.push(new URL(String(url)).hostname);
    queries.push(new URLSearchParams(String(init?.body)).get("data") ?? "");
    const a = answers[Math.min(i++, answers.length - 1)];
    if ("status" in a) return new Response("busy", { status: a.status });
    return new Response(JSON.stringify(a), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
  return queries;
}

async function addOsmSearch(owner: string, query = "dentist", city = "Vijay Nagar, Indore") {
  const res = await request(app).post("/api/v1/discovery/searches").set("Authorization", owner).send({ query, city });
  expect(res.status).toBe(201);
  expect(res.body.search.source).toBe("osm");
  return res.body.search.searchId as string;
}

async function leadRows(orgId: string) {
  const db = await getDb();
  return (await db.query<Record<string, unknown>>("select * from public.leads where organization_id = $1 order by business_name", [orgId])).rows;
}

const fetchPage = vi.fn(async () => ({ status: 200, location: null, body: SITE_HTML, truncated: false }));
const realOverpassFetch = overpassDeps.fetch;
const googleCalls: string[] = [];

beforeAll(() => {
  discoveryDeps.fetchPage = fetchPage;
});

beforeEach(() => {
  discoveryDeps.now = () => MORNING;
  fetchPage.mockClear();
  googleCalls.length = 0;
  // Any call to Google would be a bug for OpenStreetMap searches.
  vi.stubGlobal("fetch", async (url: string | URL) => {
    googleCalls.push(String(url));
    return new Response("{}", { status: 500 });
  });
});

afterEach(() => {
  overpassDeps.fetch = realOverpassFetch;
  vi.unstubAllGlobals();
});

describe("Overpass query and parsing", () => {
  it("maps common business types to OpenStreetMap tags and searches the city", () => {
    expect(tagsFor("Dentists")).toEqual([["amenity", "dentist"], ["healthcare", "dentist"]]);
    expect(tagsFor("gym")).toEqual([["leisure", "fitness_centre"]]);
    expect(tagsFor("quantum widgets")).toBeNull();
    expect(areaName("Vijay Nagar, Indore")).toBe("Indore");
    const q = buildOverpassQuery("dentist", "Vijay Nagar, Indore");
    expect(q).toContain('["name"="Indore"]');
    expect(q).toContain('nwr(area.c)["amenity"="dentist"]["name"];');
    expect(q).toContain(".c out ids;");
  });

  it("an unknown type becomes a name search, and quotes or regex characters cannot escape the query", () => {
    expect(cleanQuery('x"];out;(.*')).toBe("x out");
    const q = buildOverpassQuery('Sharma"]; node(1); ("', 'Indore"];out;("');
    expect(q).toContain('["name"~"Sharma node 1",i]');
    expect(q).toContain('["name"="Indore];out;("]'); // quotes stripped from the area name
    expect(q.match(/"/g)!.length % 2).toBe(0);
    expect(q).not.toContain('Sharma"]');
  });

  it("keeps named, open businesses once each, cleans contacts, and sorts stably", () => {
    const { areaFound, places } = parseOverpass(
      [
        AREA,
        node(30, { name: "C Dental", amenity: "dentist", website: "cdental.example", phone: "+91 98260 00000; +91 731 000 0000", email: "not-an-email" }),
        node(10, { name: "A Dental", amenity: "dentist", "contact:email": "info@adental.example", "addr:street": "MG Road", "addr:city": "Indore" }),
        node(10, { name: "A Dental", amenity: "dentist" }),
        node(20, { amenity: "dentist" }),
        node(40, { name: "Closed Dental", amenity: "dentist", disused: "yes" }),
        { type: "way", id: 5, tags: { name: "Way Clinic", amenity: "dentist", website: "javascript:alert(1)" } },
      ],
      "dentist"
    );
    expect(areaFound).toBe(true);
    expect(places.map((p) => p.osmId)).toEqual(["node/10", "node/30", "way/5"]);
    expect(places[0]).toMatchObject({ name: "A Dental", typeLabel: "dentist", email: "info@adental.example", city: "Indore", address: "MG Road, Indore" });
    expect(places[1]).toMatchObject({ website: "https://cdental.example/", phone: "+91 98260 00000" });
    expect(places[1].email).toBeUndefined();
    expect(places[2].website).toBeUndefined();
    expect(parseOverpass([], "dentist").areaFound).toBe(false);
  });
});

describe("Daily discovery from OpenStreetMap", () => {
  it("adds new businesses with their open data and attribution, audits websites, uses no credit and no Google call", async () => {
    const { orgId, owner } = await makeOrg(5);
    await addOsmSearch(owner);
    await request(app).post("/api/v1/leads").set("Authorization", owner).send({ businessName: "Known", osmId: "node/2", source: "Manual Entry" });
    const queries = stubOverpass([
      {
        elements: [
          AREA,
          node(1, { name: "Smile Dental", amenity: "dentist", website: "https://smile.example", phone: "+91 98260 11111", email: "hello@smile.example" }),
          node(2, { name: "Known", amenity: "dentist" }),
          node(3, { name: "No Site Dental", amenity: "dentist", phone: "+91 98260 22222" }),
        ],
      },
    ]);

    const res = await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    expect(res.status).toBe(200);
    expect(queries).toHaveLength(1);
    expect(googleCalls).toHaveLength(0);
    const run = res.body.runs[0];
    expect(run).toMatchObject({ status: "completed", found: 3, newLeads: 2, duplicates: 1, noWebsite: 1, audited: 1 });

    const rows = await leadRows(orgId);
    const smile = rows.find((r) => r.business_name === "Smile Dental")!;
    expect(smile).toMatchObject({
      osm_id: "node/1",
      source: "OpenStreetMap (daily)",
      website: "https://smile.example/",
      phone: "+91 98260 11111",
      email: "hello@smile.example",
      city: "Indore",
      category: "dentist",
      stage: "Prospect",
      google_place_id: null,
    });
    expect(String(smile.source_attribution)).toContain("© OpenStreetMap contributors (ODbL)");
    expect(String(smile.source_attribution)).toContain("openstreetmap.org/node/1");
    expect(Number(smile.opportunity_score)).toBeGreaterThan(0);
    expect(fetchPage).toHaveBeenCalled();

    const db = await getDb();
    const audits = await db.query("select * from public.lead_audits where lead_id = $1", [smile.lead_id]);
    expect(audits.rows).toHaveLength(1);
    const notes = await db.query<{ text: string }>("select text from public.lead_notes where lead_id = $1", [rows.find((r) => r.business_name === "No Site Dental")!.lead_id]);
    expect(notes.rows[0].text).toMatch(/No website listed on OpenStreetMap \(it may still have one/);
    expect(notes.rows[0].text).not.toMatch(/Google rating/);

    expect((await OrganizationsRepository.findById(orgId))?.credits).toBe(5);

    // Same day: the slot is used, no second request.
    await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    expect(queries).toHaveLength(1);
  });

  it(`adds at most ${OSM_PER_RUN} a day and continues with the rest the next day`, async () => {
    const { orgId, owner } = await makeOrg();
    await addOsmSearch(owner, "cafe", "Bhopal");
    const elements = [AREA, ...Array.from({ length: OSM_PER_RUN + 5 }, (_, i) => node(100 + i, { name: `Cafe ${String(i).padStart(2, "0")}`, amenity: "cafe" }))];
    stubOverpass([{ elements }]);

    const first = await DiscoveryService.runOrg(orgId, "manual");
    expect(first.runs[0]).toMatchObject({ status: "completed", found: OSM_PER_RUN + 5, newLeads: OSM_PER_RUN, duplicates: 0 });
    expect((await leadRows(orgId)).map((r) => r.osm_id)).toContain("node/100");

    discoveryDeps.now = () => NEXT_MORNING;
    const second = await DiscoveryService.runOrg(orgId, "schedule");
    expect(second.runs[0]).toMatchObject({ status: "completed", newLeads: 5, duplicates: OSM_PER_RUN });
    expect(await leadRows(orgId)).toHaveLength(OSM_PER_RUN + 5);
  });

  it("when every Overpass server is busy the slot is left skipped, so it is retried the same day", async () => {
    const { orgId, owner } = await makeOrg();
    await addOsmSearch(owner, "gym", "Pune");
    const servers: string[] = [];
    stubOverpass([{ status: 429 }, { status: 502 }, { elements: [AREA, node(7, { name: "Iron Gym", leisure: "fitness_centre" })] }], servers);

    const busy = await DiscoveryService.runOrg(orgId, "schedule");
    expect(busy.runs[0].status).toBe("skipped");
    expect(busy.runs[0].error).toMatch(/busy/);
    expect(servers).toEqual(["overpass-api.de", "overpass.kumi.systems"]);

    const retry = await DiscoveryService.runOrg(orgId, "schedule");
    expect(retry.runs[0]).toMatchObject({ status: "completed", newLeads: 1 });
    expect(servers).toHaveLength(3);
  });

  it("a busy server is followed by the next one in the same run", async () => {
    const { orgId, owner } = await makeOrg();
    await addOsmSearch(owner, "florist", "Pune");
    const servers: string[] = [];
    stubOverpass([{ status: 504 }, { elements: [AREA, node(8, { name: "Petals", shop: "florist" })] }], servers);
    const res = await DiscoveryService.runOrg(orgId, "schedule");
    expect(res.runs[0]).toMatchObject({ status: "completed", newLeads: 1 });
    expect(servers).toEqual(["overpass-api.de", "overpass.kumi.systems"]);
  });

  it("OVERPASS_URL can name other servers; anything that is not an http(s) URL is ignored", () => {
    process.env.OVERPASS_URL = "https://overpass.example/api/interpreter, file:///etc/passwd";
    try {
      expect(overpassEndpoints()).toEqual(["https://overpass.example/api/interpreter"]);
    } finally {
      delete process.env.OVERPASS_URL;
    }
    expect(overpassEndpoints()).toHaveLength(2);
  });

  it("an unknown city or a rejected query fails the run with a readable reason and creates nothing", async () => {
    const a = await makeOrg();
    await addOsmSearch(a.owner, "salon", "Nowhereville");
    stubOverpass([{ elements: [] }]);
    const notFound = await DiscoveryService.runOrg(a.orgId, "manual");
    expect(notFound.runs[0].status).toBe("failed");
    expect(notFound.runs[0].error).toMatch(/not found on OpenStreetMap/);

    const b = await makeOrg();
    await addOsmSearch(b.owner, "salon", "Indore");
    const servers: string[] = [];
    stubOverpass([{ status: 400 }], servers);
    const bad = await DiscoveryService.runOrg(b.orgId, "manual");
    expect(servers).toHaveLength(1); // a rejected query is not retried on another server
    expect(bad.runs[0]).toMatchObject({ status: "failed", error: "OpenStreetMap search failed (HTTP 400)" });
    expect(await leadRows(a.orgId)).toHaveLength(0);
    expect(await leadRows(b.orgId)).toHaveLength(0);
  });

  it("the same OpenStreetMap place can be a lead in two organizations, but only once in each", async () => {
    const a = await makeOrg();
    const b = await makeOrg();
    const dup = await request(app).post("/api/v1/leads").set("Authorization", a.owner).send({ businessName: "One", osmId: "node/77" });
    expect(dup.status).toBe(201);
    expect((await request(app).post("/api/v1/leads").set("Authorization", a.owner).send({ businessName: "Two", osmId: "node/77" })).status).toBe(409);
    expect((await request(app).post("/api/v1/leads").set("Authorization", b.owner).send({ businessName: "One", osmId: "node/77" })).status).toBe(201);
    expect((await request(app).post("/api/v1/leads").set("Authorization", a.owner).send({ businessName: "Bad", osmId: "node/1; drop" })).status).toBe(400);
  });

  it("a search can switch source; today's OpenStreetMap leads show in the New today filter and the summary", async () => {
    const { orgId, owner } = await makeOrg();
    const id = await addOsmSearch(owner, "bakery", "Indore");
    const sw = await request(app).patch(`/api/v1/discovery/searches/${id}`).set("Authorization", owner).send({ source: "google" });
    expect(sw.body.search.source).toBe("google");
    await request(app).patch(`/api/v1/discovery/searches/${id}`).set("Authorization", owner).send({ source: "osm" });
    expect((await request(app).post("/api/v1/discovery/searches").set("Authorization", owner).send({ query: "cafe", city: "Indore", source: "bing" })).status).toBe(400);

    discoveryDeps.now = () => new Date();
    stubOverpass([{ elements: [AREA, node(9, { name: "Fresh Bakes", shop: "bakery" })] }]);
    await request(app).post("/api/v1/discovery/run").set("Authorization", owner);
    const list = await request(app).get("/api/v1/leads?new=today").set("Authorization", owner);
    expect(list.body.leads.map((l: { businessName: string }) => l.businessName)).toEqual(["Fresh Bakes"]);

    const runDate = (await request(app).get("/api/v1/discovery/runs").set("Authorization", owner)).body.runs[0].runDate;
    const summary = await DiscoveryService.buildSummary(orgId, runDate);
    expect(summary).toMatch(/1 new lead from 1 search/);
    expect(summary).toMatch(/Fresh Bakes/);
  });
});
