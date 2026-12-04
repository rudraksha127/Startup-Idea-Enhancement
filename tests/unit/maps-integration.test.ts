// @vitest-environment node
import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../../backend/src/app.js";
import { ENV } from "../../backend/src/config/env.js";
import { OrganizationsRepository } from "../../backend/src/repositories/organizations.repository.js";

const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
const ORG = `org_maps_${stamp}`;
const authHeader = `Bearer ${jwt.sign(
  { userId: "test-user-id", email: "founder@agencyos.io", name: "Test Founder", role: "Founder", organizationId: ORG },
  ENV.JWT_SECRET,
  { expiresIn: "1h" }
)}`;

const realFetch = globalThis.fetch;
const KEY = "AIzaTEST_server_key_for_unit_tests_only";

/** Stubs only the Google Places call; everything else (supertest → app) uses the real fetch. */
function stubPlaces(response: { status?: number; body?: unknown }) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url).startsWith("https://places.googleapis.com/")) {
      calls.push({ url: String(url), init });
      return new Response(JSON.stringify(response.body ?? {}), { status: response.status ?? 200, headers: { "Content-Type": "application/json" } });
    }
    return realFetch(url, init);
  });
  return calls;
}

beforeAll(async () => {
  await OrganizationsRepository.create({ orgId: ORG, name: "Maps Org", slug: ORG, plan: "free", credits: 1 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.GOOGLE_MAPS_SERVER_KEY;
  delete process.env.GOOGLE_MAPS_API_KEY;
});

describe("Business discovery (Google Places API (New) only)", () => {
  it("reports NOT_CONFIGURED without a key, and search refuses instead of returning sample data", async () => {
    const status = await request(app).get("/api/v1/maps/status").set("Authorization", authHeader);
    expect(status.status).toBe(200);
    expect(status.body).toMatchObject({ configured: false, status: "NOT_CONFIGURED", provider: "Google Places API (New)" });

    const res = await request(app).post("/api/v1/maps/places/search").set("Authorization", authHeader).send({ query: "dentist", city: "Indore" });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("PLACES_NOT_CONFIGURED");
    expect(res.body.places).toBeUndefined();
  });

  it("validates the search", async () => {
    process.env.GOOGLE_MAPS_SERVER_KEY = KEY;
    const res = await request(app).post("/api/v1/maps/places/search").set("Authorization", authHeader).send({ query: "x" });
    expect(res.status).toBe(400);
  });

  it("returns exactly what Google returned: missing fields stay null, nothing is invented", async () => {
    process.env.GOOGLE_MAPS_SERVER_KEY = KEY;
    const calls = stubPlaces({
      body: {
        places: [
          {
            id: "ChIJ_full",
            displayName: { text: "Sharma Dental" },
            formattedAddress: "Vijay Nagar, Indore",
            location: { latitude: 22.75, longitude: 75.89 },
            rating: 4.6,
            userRatingCount: 212,
            primaryType: "dentist",
            primaryTypeDisplayName: { text: "Dentist" },
            websiteUri: "https://sharmadental.example",
            internationalPhoneNumber: "+91 98765 43210",
            googleMapsUri: "https://maps.google.com/?cid=1",
            businessStatus: "OPERATIONAL",
          },
          { id: "ChIJ_bare", displayName: { text: "Bare Clinic" } },
        ],
        nextPageToken: "next-1",
      },
    });

    // One of the places is already a lead of this organization.
    const lead = await request(app).post("/api/v1/leads").set("Authorization", authHeader).send({ businessName: "Bare Clinic", googlePlaceId: "ChIJ_bare", source: "Google Places" });
    expect(lead.status).toBe(201);

    const res = await request(app).post("/api/v1/maps/places/search").set("Authorization", authHeader).send({ query: "dentist", city: "Indore" });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ textQuery: "dentist in Indore" });
    expect((calls[0].init?.headers as Record<string, string>)["X-Goog-Api-Key"]).toBe(KEY);

    expect(res.body.source).toBe("Google Places API (New)");
    expect(res.body.nextPageToken).toBe("next-1");
    expect(res.body.places[0]).toMatchObject({
      placeId: "ChIJ_full",
      name: "Sharma Dental",
      rating: 4.6,
      reviewCount: 212,
      typeLabel: "Dentist",
      phone: "+91 98765 43210",
      website: "https://sharmadental.example",
      alreadyLead: false,
    });
    expect(res.body.places[1]).toMatchObject({
      placeId: "ChIJ_bare",
      rating: null,
      reviewCount: null,
      phone: null,
      website: null,
      address: null,
      alreadyLead: true,
      leadId: lead.body.lead.leadId,
    });
    expect(JSON.stringify(res.body)).not.toMatch(/opportunityScore|priceRange|Sample Directory/);
  });

  it("turns Google errors into clear messages instead of falling back", async () => {
    process.env.GOOGLE_MAPS_SERVER_KEY = KEY;
    stubPlaces({ status: 403, body: { error: { message: "API key not valid" } } });
    const res = await request(app).post("/api/v1/maps/places/search").set("Authorization", authHeader).send({ query: "gym", city: "Bhopal" });
    expect(res.status).toBe(502);
    expect(res.body.code).toBe("PLACES_ERROR");
    expect(res.body.error).toMatch(/rejected the API key/);
  });

  it("no longer serves the fake autocomplete or place-details endpoints", async () => {
    expect((await request(app).get("/api/v1/maps/places/autocomplete?input=Spice").set("Authorization", authHeader)).status).toBe(404);
    expect((await request(app).get("/api/v1/maps/places/dir-1").set("Authorization", authHeader)).status).toBe(404);
  });
});
