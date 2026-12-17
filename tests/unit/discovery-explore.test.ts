// @vitest-environment node
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";
import { TemplatesRepository } from "../../backend/src/repositories/templates.repository.js";
import { overpassDeps, parseOverpass } from "../../backend/src/integrations/overpass.js";
import { nominatimDeps } from "../../backend/src/integrations/nominatim.js";

const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const ORG = `org_explore_${stamp}`;
const OTHER_ORG = `org_explore_other_${stamp}`;
const tokenFor = (orgId: string, userId = "usr_1") =>
  `Bearer ${jwt.sign({ userId, email: "founder@agencyos.io", name: "Founder", role: "Founder", organizationId: orgId }, ENV.JWT_SECRET, {
    expiresIn: "1h",
  })}`;

const auth = tokenFor(ORG);
const otherAuth = tokenFor(OTHER_ORG, "usr_2");

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG, name: "Explore Org", slug: ORG, plan: "pro", credits: 10 });
  await OrganizationsRepository.create({ orgId: OTHER_ORG, name: "Other Org", slug: OTHER_ORG, plan: "free", credits: 1 });
  await TemplatesRepository.create({
    templateId: `tpl_gym_${stamp}`,
    organizationId: ORG,
    name: "Gym Growth & Membership Website",
    category: "Gyms & Fitness",
    description: "Membership management and online trial booking",
    basePrice: 35000,
    featuresJson: JSON.stringify(["Online booking", "Membership CRM", "WhatsApp reminders"]),
  });
});

afterEach(() => {
  overpassDeps.fetch = (...args) => fetch(...args);
  nominatimDeps.fetch = (...args) => fetch(...args);
  vi.unstubAllGlobals();
  delete process.env.GOOGLE_MAPS_SERVER_KEY;
});

describe("GeoProspecting Explore, Bulk Save, and Category Directory", () => {
  it("extracts node lat/lon and way center lat/lon from Overpass elements", () => {
    const { areaFound, places } = parseOverpass(
      [
        { type: "area", id: 1 },
        { type: "node", id: 10, lat: 22.7533, lon: 75.8937, tags: { name: "Cult Gym Vijaynagar", leisure: "fitness_centre" } },
        { type: "way", id: 20, center: { lat: 22.741, lon: 75.882 }, tags: { name: "Power Zone Gym", leisure: "fitness_centre", phone: "+91 98260 12345" } },
      ],
      "gym"
    );
    expect(areaFound).toBe(true);
    expect(places).toHaveLength(2);
    expect(places[0].location).toEqual({ lat: 22.7533, lng: 75.8937 });
    expect(places[1].location).toEqual({ lat: 22.741, lng: 75.882 });
  });

  it("explores Indore Gyms via free OpenStreetMap, scores prospects, matches real org packages, and never fabricates missing fields", async () => {
    overpassDeps.fetch = async () =>
      new Response(
        JSON.stringify({
          elements: [
            { type: "area", id: 1 },
            {
              type: "node",
              id: 101,
              lat: 22.7533,
              lon: 75.8937,
              tags: { name: "Vijaynagar Iron Gym", leisure: "fitness_centre", "addr:suburb": "Vijay Nagar", "addr:city": "Indore" },
            },
            {
              type: "way",
              id: 202,
              center: { lat: 22.742, lon: 75.881 },
              tags: {
                name: "Indore Fit Hub",
                leisure: "fitness_centre",
                website: "https://indorefithub.example",
                phone: "+91 98260 99999",
                "addr:city": "Indore",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const res = await request(app)
      .post("/api/v1/discovery/explore")
      .set("Authorization", auth)
      .send({ city: "Indore", categories: ["gyms"], limit: 50, source: "auto" });

    expect(res.status).toBe(200);
    expect(res.body.provider).toBe("osm");
    expect(res.body.places).toHaveLength(2);

    const noSite = res.body.places.find((p: { name: string }) => p.name === "Vijaynagar Iron Gym");
    expect(noSite.location).toEqual({ lat: 22.7533, lng: 75.8937 });
    expect(noSite.phone).toBeNull();
    expect(noSite.website).toBeNull();
    expect(noSite.rating).toBeNull();
    expect(noSite.qualification.score).toBeGreaterThan(0);
    expect(noSite.qualification.missingInfo.some((m: string) => /No official website/i.test(m))).toBe(true);
    expect(noSite.serviceRecommendations[0]).toMatchObject({
      name: "Gym Growth & Membership Website",
      inCatalog: true,
      basePrice: 35000,
    });
  });

  it("saves selected prospects in bulk with deterministic dedupe and shows them in the category directory (tenant-isolated)", async () => {
    const saveRes = await request(app)
      .post("/api/v1/discovery/save-bulk")
      .set("Authorization", auth)
      .send({
        items: [
          {
            id: "node/101",
            source: "OpenStreetMap",
            name: "Vijaynagar Iron Gym",
            category: "Gyms & Fitness",
            city: "Indore",
            osmId: "node/101",
          },
          {
            id: "way/202",
            source: "OpenStreetMap",
            name: "Indore Fit Hub",
            category: "Gyms & Fitness",
            city: "Indore",
            phone: "+91 98260 99999",
            website: "https://indorefithub.example",
            osmId: "way/202",
          },
        ],
      });

    expect(saveRes.status).toBe(200);
    expect(saveRes.body).toMatchObject({ created: 2, duplicates: 0, errors: 0 });

    // Re-saving the same items is deduplicated cleanly.
    const dupRes = await request(app)
      .post("/api/v1/discovery/save-bulk")
      .set("Authorization", auth)
      .send({
        items: [{ id: "node/101", source: "OpenStreetMap", name: "Vijaynagar Iron Gym", category: "Gyms & Fitness", city: "Indore", osmId: "node/101" }],
      });
    expect(dupRes.status).toBe(200);
    expect(dupRes.body).toMatchObject({ created: 0, duplicates: 1, errors: 0 });

    // Category directory reflects saved leads for ORG, and 0 for OTHER_ORG.
    const dirOwn = await request(app).get("/api/v1/discovery/directory?category=gyms").set("Authorization", auth);
    expect(dirOwn.status).toBe(200);
    expect(dirOwn.body.leads).toHaveLength(2);
    const gymStat = dirOwn.body.categories.find((c: { slug: string }) => c.slug === "gyms");
    expect(gymStat.total).toBe(2);

    const dirOther = await request(app).get("/api/v1/discovery/directory?category=gyms").set("Authorization", otherAuth);
    expect(dirOther.status).toBe(200);
    expect(dirOther.body.leads).toHaveLength(0);
  });

  it("falls back transparently to OpenStreetMap in auto mode when Google Places rejects the key (403)", async () => {
    process.env.GOOGLE_MAPS_SERVER_KEY = "AIzaTEST_rejected_server_key_for_test";
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      if (String(url).startsWith("https://places.googleapis.com/")) {
        return new Response(JSON.stringify({ error: { code: 403, status: "PERMISSION_DENIED" } }), { status: 403 });
      }
      return realFetch(url, init);
    });
    overpassDeps.fetch = async () =>
      new Response(
        JSON.stringify({
          elements: [
            { type: "area", id: 1 },
            { type: "node", id: 303, lat: 22.75, lon: 75.89, tags: { name: "Fallback Gym", leisure: "fitness_centre" } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const autoRes = await request(app)
      .post("/api/v1/discovery/explore")
      .set("Authorization", auth)
      .send({ city: "Indore", categories: ["gyms"], source: "auto" });
    expect(autoRes.status).toBe(200);
    expect(autoRes.body.provider).toBe("osm");
    expect(autoRes.body.fallbackNotice).toMatch(/Switched automatically to OpenStreetMap/i);
    expect(autoRes.body.places[0].name).toBe("Fallback Gym");

    const explicitGoogleRes = await request(app)
      .post("/api/v1/discovery/explore")
      .set("Authorization", auth)
      .send({ city: "Indore", categories: ["gyms"], source: "google" });
    expect(explicitGoogleRes.status).toBe(502);
  });

  it("falls back to free OpenStreetMap Nominatim when Overpass servers are busy (502/504)", async () => {
    overpassDeps.fetch = async () => new Response("busy", { status: 502 });
    nominatimDeps.fetch = async () =>
      new Response(
        JSON.stringify([
          {
            osm_type: "node",
            osm_id: 909,
            lat: "22.751",
            lon: "75.891",
            name: "Nominatim Gym Indore",
            display_name: "Nominatim Gym Indore, Vijay Nagar, Indore, MP",
            type: "fitness_centre",
            address: { city: "Indore" },
            extratags: { phone: "+91 98260 44444" },
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const res = await request(app)
      .post("/api/v1/discovery/explore")
      .set("Authorization", auth)
      .send({ city: "Indore", categories: ["gyms"], source: "osm" });

    expect(res.status).toBe(200);
    expect(res.body.provider).toBe("osm");
    expect(res.body.fallbackNotice).toMatch(/Nominatim/i);
    expect(res.body.places[0]).toMatchObject({
      osmId: "node/909",
      name: "Nominatim Gym Indore",
      phone: "+91 98260 44444",
      location: { lat: 22.751, lng: 75.891 },
    });
  });

  it("merges Google Places ratings and OpenStreetMap POIs in hybrid mode and gracefully handles Google 403", async () => {
    process.env.GOOGLE_MAPS_SERVER_KEY = "AIzaTEST_hybrid_server_key_123456";
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
      if (String(url).startsWith("https://places.googleapis.com/")) {
        return new Response(
          JSON.stringify({
            places: [
              {
                id: "ChIJ_hybrid_1",
                displayName: { text: "Cult Gym Vijaynagar" },
                formattedAddress: "Vijay Nagar, Indore, MP",
                location: { latitude: 22.753, longitude: 75.893 },
                rating: 4.6,
                userRatingCount: 412,
                primaryTypeDisplayName: { text: "Gym" },
                nationalPhoneNumber: "0120 634 1899",
                websiteUri: "https://cult.fit",
                businessStatus: "OPERATIONAL",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return realFetch(url, init);
    });
    overpassDeps.fetch = async () =>
      new Response(
        JSON.stringify({
          elements: [
            { type: "area", id: 1 },
            {
              type: "node",
              id: 501,
              lat: 22.753,
              lon: 75.893,
              tags: { name: "Cult Gym Vijaynagar", leisure: "fitness_centre", opening_hours: "Mo-Su 06:00-22:00" },
            },
            {
              type: "node",
              id: 502,
              lat: 22.741,
              lon: 75.881,
              tags: { name: "Unique OSM Fitness", leisure: "fitness_centre", "addr:city": "Indore" },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const hybridRes = await request(app)
      .post("/api/v1/discovery/explore")
      .set("Authorization", auth)
      .send({ city: "Indore", categories: ["gyms"], source: "hybrid", limit: 25, excludeChains: false });

    expect(hybridRes.status).toBe(200);
    expect(hybridRes.body.provider).toBe("hybrid");
    expect(hybridRes.body.capabilities).toMatchObject({ google: true, osm: true, googleCount: 1, osmCount: 2 });
    // Merged Cult Gym Vijaynagar once with Google rating + OSM openingHours, plus Unique OSM Fitness.
    expect(hybridRes.body.places).toHaveLength(2);
    const mergedCult = hybridRes.body.places.find((p: { name: string }) => p.name === "Cult Gym Vijaynagar");
    expect(mergedCult.rating).toBe(4.6);
    expect(mergedCult.openingHours).toBe("Mo-Su 06:00-22:00");
  });

  it("filters unnamed road hits in Nominatim and rejects SSRF URLs on enrich-preview", async () => {
    overpassDeps.fetch = async () => new Response("busy", { status: 502 });
    nominatimDeps.fetch = async (url: string | URL) => {
      const s = String(url);
      if (s.includes("q=Indore")) {
        return new Response(JSON.stringify([{ boundingbox: ["22.56", "22.88", "75.70", "76.02"], lat: "22.72", lon: "75.86" }]), { status: 200 });
      }
      if (s.includes("nodes.json")) {
        return new Response(JSON.stringify({ elements: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify([
          { osm_type: "way", osm_id: 1, lat: "22.72", lon: "75.86", class: "highway", display_name: "Ring Road, Indore", name: "" },
          { osm_type: "node", osm_id: 777, lat: "22.75", lon: "75.89", class: "leisure", type: "fitness_centre", name: "Clean Named Gym", display_name: "Clean Named Gym, Indore", address: { city: "Indore" } },
        ]),
        { status: 200 }
      );
    };

    const res = await request(app)
      .post("/api/v1/discovery/explore")
      .set("Authorization", auth)
      .send({ city: "Indore", categories: ["gyms"], source: "hybrid" });

    expect(res.status).toBe(200);
    expect(res.body.places.map((p: { name: string }) => p.name)).toEqual(["Clean Named Gym"]);

    const ssrfRes = await request(app)
      .post("/api/v1/discovery/enrich-preview")
      .set("Authorization", auth)
      .send({ website: "http://127.0.0.1:4000/secret" });
    expect(ssrfRes.status).toBe(400);
  });

  it("falls back to OSM v0.6 cgimap commercial tiles when both Overpass (502) and Nominatim (629) rate-limit", async () => {
    overpassDeps.fetch = async () => new Response("busy", { status: 502 });
    nominatimDeps.fetch = async (url: string | URL) => {
      const s = String(url);
      if (s.includes("/api/0.6/map.json")) {
        return new Response(
          JSON.stringify({
            elements: [
              { type: "node", id: 1, lat: 22.752, lon: 75.893, tags: { name: "Cgimap Power Gym", leisure: "fitness_centre", phone: "+91 98260 33333" } },
              { type: "node", id: 2, lat: 22.748, lon: 75.891 },
              { type: "way", id: 20, nodes: [2], tags: { name: "Way Yoga Studio", sport: "yoga", opening_hours: "Mo-Sa 06:00-21:00" } },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("Error 629", { status: 629 });
    };

    const res = await request(app)
      .post("/api/v1/discovery/explore")
      .set("Authorization", auth)
      .send({ city: "Indore", categories: ["gyms"], source: "hybrid" });

    expect(res.status).toBe(200);
    expect(res.body.provider).toBe("hybrid");
    expect(res.body.places.map((p: { name: string }) => p.name)).toEqual(["Cgimap Power Gym", "Way Yoga Studio"]);
    expect(res.body.places[1].location).toEqual({ lat: 22.748, lng: 75.891 });
  });

  it("excludes enterprise/chain brands like Cashify, Tanishq, and Domino's while prioritizing high-convert SMBs", async () => {
    overpassDeps.fetch = async () =>
      new Response(
        JSON.stringify({
          elements: [
            { type: "area", id: 1 },
            { type: "node", id: 801, lat: 22.751, lon: 75.891, tags: { name: "Cashify Mobile Store Indore", shop: "electronics", phone: "+91 98260 11111" } },
            { type: "node", id: 802, lat: 22.752, lon: 75.892, tags: { name: "Tanishq Jewellery Showroom", shop: "jewelry", website: "https://tanishq.co.in" } },
            { type: "node", id: 803, lat: 22.753, lon: 75.893, tags: { name: "Apex Mobile Repair & Studio", shop: "electronics", phone: "+91 98260 22222", email: "owner@apexmobile.example" } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const res = await request(app)
      .post("/api/v1/discovery/explore")
      .set("Authorization", auth)
      .send({ city: "Indore", categories: ["retail"], source: "hybrid", excludeChains: true });

    expect(res.status).toBe(200);
    expect(res.body.excludedChainsCount).toBe(2);
    expect(res.body.places).toHaveLength(1);
    expect(res.body.places[0]).toMatchObject({
      name: "Apex Mobile Repair & Studio",
      icp: expect.objectContaining({ isExcludedChain: false, contactable: true, conversionTier: "High-Convert SMB" }),
    });
  });

  it("runs autonomous SMB campaign excluding Cashify chains, queues outreach, and tracks daily closing target", async () => {
    overpassDeps.fetch = async () =>
      new Response(
        JSON.stringify({
          elements: [
            { type: "area", id: 1 },
            { type: "node", id: 901, lat: 22.75, lon: 75.89, tags: { name: "Cashify Express", shop: "electronics", email: "store@cashify.in" } },
            { type: "node", id: 902, lat: 22.751, lon: 75.891, tags: { name: "Indore Zenith Dental", amenity: "clinic", email: "care@zenithdental.example", phone: "+91 98260 66666" } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const camp = await request(app)
      .post("/api/v1/discovery/autonomous-campaign")
      .set("Authorization", auth)
      .send({
        cities: ["Indore"],
        categories: ["healthcare"],
        source: "osm",
        excludeChains: true,
        autoEnrichWebsites: false,
        autoQueueOutreach: true,
        targetClosingsPerDay: 15,
      });

    expect(camp.status).toBe(200);
    expect(camp.body.excludedChainsSkipped).toBe(1);
    expect(camp.body.leadsSaved).toBe(1);
    expect(camp.body.outreachQueued).toBe(1);
    expect(camp.body.targetStatus).toMatchObject({
      targetClosingsPerDay: 15,
      actualToday: expect.objectContaining({
        discoveredToday: expect.any(Number),
        outreachPendingApproval: expect.any(Number),
      }),
    });

    const daily = await request(app).get("/api/v1/discovery/daily-target?target=12").set("Authorization", auth);
    expect(daily.status).toBe(200);
    expect(daily.body.targetClosingsPerDay).toBe(12);
    expect(daily.body.actualToday.outreachPendingApproval).toBeGreaterThanOrEqual(1);
  });
});
