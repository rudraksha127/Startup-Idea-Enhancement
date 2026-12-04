import { z } from "zod";
import { HttpError } from "../../common/http-error.js";
import { getDb } from "../../infrastructure/persistence/sql/database.js";

/**
 * Business discovery through the official Google Places API (New) only (AGENTS.md rule 6).
 *
 * - No key, no results: there is no sample or fallback data.
 * - Every field is what Google returned; anything missing stays null (no invented ratings,
 *   review counts, scores or opening hours).
 * - Results are not cached or stored here (Google Maps Platform terms §3.2.3). Only the place ID,
 *   which Google allows to be kept, is matched against the organization's existing leads.
 */
export interface PlaceResult {
  placeId: string;
  name: string;
  primaryType: string | null;
  typeLabel: string | null;
  address: string | null;
  location: { lat: number; lng: number } | null;
  rating: number | null;
  reviewCount: number | null;
  phone: string | null;
  website: string | null;
  googleMapsUrl: string | null;
  businessStatus: string | null;
  /** True when this place is already one of the organization's leads. */
  alreadyLead: boolean;
  leadId: string | null;
}

export const searchSchema = z
  .object({
    query: z.string().trim().min(2, "Say what kind of business to look for").max(120),
    city: z.string().trim().min(2, "Say which city or area").max(120),
    pageToken: z.string().trim().max(500).optional(),
  })
  .strip();

const FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.location",
  "places.rating",
  "places.userRatingCount",
  "places.primaryType",
  "places.primaryTypeDisplayName",
  "places.websiteUri",
  "places.internationalPhoneNumber",
  "places.nationalPhoneNumber",
  "places.googleMapsUri",
  "places.businessStatus",
  "nextPageToken",
].join(",");

const hasValue = (v?: string) => Boolean(v && v.trim().length > 10 && !/placeholder|your_|changeme/i.test(v));
const serverKey = () => process.env.GOOGLE_MAPS_SERVER_KEY || process.env.GOOGLE_MAPS_API_KEY || "";

interface GooglePlace {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  location?: { latitude: number; longitude: number };
  rating?: number;
  userRatingCount?: number;
  primaryType?: string;
  primaryTypeDisplayName?: { text?: string };
  websiteUri?: string;
  internationalPhoneNumber?: string;
  nationalPhoneNumber?: string;
  googleMapsUri?: string;
  businessStatus?: string;
}

export class MapsService {
  static getStatus() {
    const configured = hasValue(serverKey());
    return {
      configured,
      status: configured ? "CONFIGURED" : "NOT_CONFIGURED",
      provider: "Google Places API (New)",
      env: ["GOOGLE_MAPS_SERVER_KEY"],
      message: configured
        ? "A server key is set. Searches call Google Places API (New) and are billed to that key."
        : "No server key: business search is off. Set GOOGLE_MAPS_SERVER_KEY in the API server's environment.",
      attribution: "Results from Google Maps",
    };
  }

  static async searchPlaces(orgId: string, body: unknown): Promise<{ places: PlaceResult[]; nextPageToken: string | null; source: string }> {
    const input = searchSchema.parse(body ?? {});
    const key = serverKey();
    if (!hasValue(key)) {
      throw new HttpError(503, "Business search needs a Google Places API key (GOOGLE_MAPS_SERVER_KEY). No sample results are shown.", "PLACES_NOT_CONFIGURED");
    }

    let response: Response;
    try {
      response = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELD_MASK },
        body: JSON.stringify({
          textQuery: `${input.query} in ${input.city}`,
          pageSize: 20,
          ...(input.pageToken ? { pageToken: input.pageToken } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new HttpError(502, "Google Places could not be reached. Try again.", "PLACES_UNREACHABLE");
    }
    if (!response.ok) {
      const status = response.status;
      throw new HttpError(
        502,
        status === 403 || status === 401
          ? "Google rejected the API key (check that Places API (New) is enabled for it)."
          : status === 429
            ? "Google Places quota reached. Try again later."
            : `Google Places returned an error (HTTP ${status}).`,
        "PLACES_ERROR",
        { upstreamStatus: status }
      );
    }

    const data = (await response.json()) as { places?: GooglePlace[]; nextPageToken?: string };
    const places = Array.isArray(data.places) ? data.places : [];

    // Mark places that are already leads (place IDs may be stored; see the class comment).
    const ids = places.map((p) => p.id).filter(Boolean);
    const known = new Map<string, string>();
    if (ids.length > 0) {
      const db = await getDb();
      const { rows } = await db.query<{ google_place_id: string; lead_id: string }>(
        "select google_place_id, lead_id from public.leads where organization_id = $1 and google_place_id = any($2::text[])",
        [orgId, ids]
      );
      for (const r of rows) known.set(r.google_place_id, r.lead_id);
    }

    return {
      places: places.map((p) => ({
        placeId: p.id,
        name: p.displayName?.text ?? "",
        primaryType: p.primaryType ?? null,
        typeLabel: p.primaryTypeDisplayName?.text ?? null,
        address: p.formattedAddress ?? null,
        location: p.location ? { lat: p.location.latitude, lng: p.location.longitude } : null,
        rating: typeof p.rating === "number" ? p.rating : null,
        reviewCount: typeof p.userRatingCount === "number" ? p.userRatingCount : null,
        phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? null,
        website: p.websiteUri ?? null,
        googleMapsUrl: p.googleMapsUri ?? null,
        businessStatus: p.businessStatus ?? null,
        alreadyLead: known.has(p.id),
        leadId: known.get(p.id) ?? null,
      })),
      nextPageToken: data.nextPageToken ?? null,
      source: "Google Places API (New)",
    };
  }
}
