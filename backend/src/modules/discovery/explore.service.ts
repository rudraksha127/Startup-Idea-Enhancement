import { z } from "zod";
import { HttpError } from "../../common/http-error.js";
import { DiscoveryRepository } from "../../repositories/discovery.repository.js";
import { LeadsRepository } from "../../repositories/leads.repository.js";
import { TemplatesRepository } from "../../repositories/templates.repository.js";
import { OSM_ATTRIBUTION, OSM_BUSY, areaName, searchOsm, type OsmPlace } from "../../integrations/overpass.js";
import { searchNominatim } from "../../integrations/nominatim.js";
import { MapsService, type PlaceResult } from "../maps/maps.service.js";
import { LeadsService, type Actor } from "../leads/leads.service.js";
import { runBackendWebsiteAudit, UnsafeAuditUrlError, validateAuditUrl } from "../leads/website-audit-engine.js";
import { safeGet } from "../leads/safe-fetch.js";
import { extractContacts, findContactPage, type FoundContact } from "../contacts/extract.js";
import { hasConfiguredLiveLlm, runOptionalLlmNarrative } from "../agents/llm-gateway.js";
import type { TemplateRecord } from "../../infrastructure/persistence/records.js";
import {
  INDUSTRY_CATALOG,
  findIndustryBySlugOrQuery,
  matchServicePackages,
  qualifyProspect,
  type ProspectQualification,
  type ServiceRecommendationItem,
} from "./catalog.js";
import { cityFromAddress } from "./scoring.js";
import { assessSmbIcp, type SmbIcpAssessment } from "./icp-filter.js";

const exploreSchema = z
  .object({
    city: z.string().trim().min(2, "Enter a city name (e.g. Indore)").max(120),
    locality: z.string().trim().max(120).optional(),
    state: z.string().trim().max(120).optional(),
    country: z.string().trim().max(120).optional(),
    query: z.string().trim().max(120).optional(),
    categories: z.array(z.string().trim().min(1).max(80)).max(9).optional(),
    keywords: z.string().trim().max(120).optional(),
    radiusKm: z.coerce.number().min(1).max(100).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    source: z.enum(["hybrid", "auto", "osm", "google"]).default("hybrid"),
    excludeChains: z.boolean().default(true),
    excludedBrands: z.array(z.string().trim().min(2).max(80)).max(50).optional(),
    pageToken: z.string().trim().max(500).optional(),
  })
  .strip();

const enrichPreviewSchema = z
  .object({
    website: z.string().trim().min(3, "Website URL is required").max(500),
    name: z.string().trim().max(200).optional(),
    category: z.string().trim().max(100).optional(),
    city: z.string().trim().max(100).optional(),
  })
  .strip();

const bulkItemSchema = z
  .object({
    id: z.string().trim().min(1).max(200),
    source: z.enum(["OpenStreetMap", "Google Places"]),
    name: z.string().trim().min(1).max(200),
    category: z.string().trim().max(100).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    address: z.string().trim().max(300).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    email: z.string().trim().max(254).nullable().optional(),
    website: z.string().trim().max(500).nullable().optional(),
    osmId: z.string().trim().max(60).nullable().optional(),
    googlePlaceId: z.string().trim().max(300).nullable().optional(),
    sourceAttribution: z.string().trim().max(500).optional(),
  })
  .strip();

const bulkSaveSchema = z
  .object({
    items: z.array(bulkItemSchema).min(1, "Select at least one business").max(100),
  })
  .strip();

export interface ExploredBusiness {
  id: string;
  source: "OpenStreetMap" | "Google Places";
  osmId: string | null;
  googlePlaceId: string | null;
  name: string;
  categorySlug: string | null;
  categoryLabel: string;
  typeLabel: string | null;
  address: string | null;
  city: string;
  location: { lat: number; lng: number } | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  googleMapsUrl: string | null;
  businessStatus: string | null;
  openingHours?: string | null;
  alreadyLead: boolean;
  leadId: string | null;
  qualification: ProspectQualification;
  icp: SmbIcpAssessment;
  serviceRecommendations: ServiceRecommendationItem[];
  checkedAt: string;
}

export interface CategorySummary {
  slug: string;
  label: string;
  count: number;
  savedCount: number;
  pinColor: string;
}

function normKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function mapGooglePlace(
  p: PlaceResult,
  fallbackQuery: string,
  fallbackCity: string,
  orgPackages: TemplateRecord[],
  checkedAt: string,
  excludedBrands?: readonly string[]
): ExploredBusiness {
  const industry = findIndustryBySlugOrQuery(p.typeLabel ?? fallbackQuery);
  const serviceRecommendations = matchServicePackages(industry, p.typeLabel, orgPackages, Boolean(p.website));
  const qualification = qualifyProspect({
    name: p.name,
    category: p.typeLabel ?? industry?.label ?? null,
    address: p.address,
    phone: p.phone,
    email: null,
    website: p.website,
    rating: p.rating,
    reviewCount: p.reviewCount,
    hasCoordinates: Boolean(p.location),
    source: "Google Places",
    matchedServices: serviceRecommendations,
  });
  const icp = assessSmbIcp({
    name: p.name,
    website: p.website,
    phone: p.phone,
    email: null,
    baseScore: qualification.score,
    extraExclusions: excludedBrands,
  });
  return {
    id: p.placeId,
    source: "Google Places",
    osmId: null,
    googlePlaceId: p.placeId,
    name: p.name,
    categorySlug: industry?.slug ?? null,
    categoryLabel: industry?.label ?? p.typeLabel ?? "General",
    typeLabel: p.typeLabel,
    address: p.address,
    city: cityFromAddress(p.address, fallbackCity),
    location: p.location,
    phone: p.phone,
    email: null,
    website: p.website,
    rating: p.rating,
    reviewCount: p.reviewCount,
    googleMapsUrl: p.googleMapsUrl,
    businessStatus: p.businessStatus,
    alreadyLead: p.alreadyLead,
    leadId: p.leadId,
    qualification,
    icp,
    serviceRecommendations,
    checkedAt,
  };
}

function mapOsmPlace(
  entry: { place: OsmPlace; industrySlug: string | null; industryLabel: string },
  existingLeadId: string | null,
  fallbackCity: string,
  orgPackages: TemplateRecord[],
  checkedAt: string,
  excludedBrands?: readonly string[]
): ExploredBusiness {
  const { place, industrySlug, industryLabel } = entry;
  const industry = findIndustryBySlugOrQuery(industrySlug ?? place.typeLabel);
  const serviceRecommendations = matchServicePackages(industry, place.typeLabel ?? null, orgPackages, Boolean(place.website));
  const qualification = qualifyProspect({
    name: place.name,
    category: place.typeLabel ?? industry?.label ?? industryLabel,
    address: place.address ?? null,
    phone: place.phone ?? null,
    email: place.email ?? null,
    website: place.website ?? null,
    rating: null,
    reviewCount: null,
    hasCoordinates: Boolean(place.location),
    source: "OpenStreetMap",
    matchedServices: serviceRecommendations,
  });
  const icp = assessSmbIcp({
    name: place.name,
    website: place.website,
    phone: place.phone,
    email: place.email,
    baseScore: qualification.score,
    extraExclusions: excludedBrands,
  });
  return {
    id: place.osmId,
    source: "OpenStreetMap",
    osmId: place.osmId,
    googlePlaceId: null,
    name: place.name,
    categorySlug: industry?.slug ?? industrySlug,
    categoryLabel: industry?.label ?? industryLabel,
    typeLabel: place.typeLabel ?? null,
    address: place.address ?? null,
    city: place.city ?? areaName(fallbackCity),
    location: place.location ?? null,
    phone: place.phone ?? null,
    email: place.email ?? null,
    website: place.website ?? null,
    rating: null,
    reviewCount: null,
    googleMapsUrl: place.location
      ? `https://www.openstreetmap.org/?mlat=${place.location.lat}&mlon=${place.location.lng}#map=17/${place.location.lat}/${place.location.lng}`
      : null,
    businessStatus: "OPERATIONAL",
    openingHours: place.openingHours ?? null,
    alreadyLead: Boolean(existingLeadId),
    leadId: existingLeadId,
    qualification,
    icp,
    serviceRecommendations,
    checkedAt,
  };
}

async function collectOsmBusinesses(
  orgId: string,
  input: z.infer<typeof exploreSchema>,
  targetCategories: Array<{ slug: string | null; label: string; query: string }>,
  orgPackages: TemplateRecord[],
  checkedAt: string
): Promise<{ businesses: ExploredBusiness[]; usedNominatim: boolean }> {
  const rawLimit = input.excludeChains ? Math.min(100, input.limit * 2) : input.limit;
  const perCategoryCap = Math.max(15, Math.ceil(rawLimit / targetCategories.length));
  const collected: Array<{ place: OsmPlace; industrySlug: string | null; industryLabel: string }> = [];
  const seenOsm = new Set<string>();
  const localityNeedle = input.locality?.trim().toLowerCase() ?? "";
  const keywordNeedle = input.keywords?.trim().toLowerCase() ?? "";
  const multiCategory = targetCategories.length > 1;
  const startedAt = Date.now();
  const categoryBudgetMs = multiCategory ? 14_000 : 30_000;
  let anyAreaFound = false;
  let overpassBusy = false;
  let usedNominatim = false;
  let lastBusyErr: HttpError | null = null;

  for (const target of targetCategories) {
    if (multiCategory && collected.length > 0 && Date.now() - startedAt >= categoryBudgetMs) break;
    let osmRes: Awaited<ReturnType<typeof searchOsm>>;
    if (overpassBusy) {
      const nom = await searchNominatim(target.query, input.city, perCategoryCap);
      usedNominatim = true;
      osmRes = { areaFound: nom.places.length > 0, places: nom.places };
    } else {
      try {
        osmRes = await searchOsm(target.query, input.city, { timeoutMs: multiCategory ? 3_500 : 4_500 });
      } catch (err) {
        if (err instanceof HttpError && err.code === OSM_BUSY) {
          overpassBusy = true;
          lastBusyErr = err;
          const nom = await searchNominatim(target.query, input.city, perCategoryCap);
          usedNominatim = true;
          osmRes = { areaFound: nom.places.length > 0, places: nom.places };
          if (nom.places.length === 0 && !multiCategory) throw err;
        } else {
          throw err;
        }
      }
    }

    if (osmRes.areaFound) anyAreaFound = true;
    let filtered = osmRes.places;
    if (localityNeedle) {
      const localMatches = filtered.filter((p) => (p.address ?? "").toLowerCase().includes(localityNeedle));
      if (localMatches.length > 0) filtered = localMatches;
    }
    if (keywordNeedle) {
      const kwMatches = filtered.filter(
        (p) => p.name.toLowerCase().includes(keywordNeedle) || (p.typeLabel ?? "").toLowerCase().includes(keywordNeedle)
      );
      if (kwMatches.length > 0) filtered = kwMatches;
    }
    let addedForCat = 0;
    for (const p of filtered) {
      if (seenOsm.has(p.osmId)) continue;
      seenOsm.add(p.osmId);
      collected.push({ place: p, industrySlug: target.slug, industryLabel: target.label });
      addedForCat++;
      if (addedForCat >= perCategoryCap || collected.length >= rawLimit) break;
    }
    if (collected.length >= rawLimit) break;
  }

  if (!anyAreaFound && collected.length === 0) {
    if (lastBusyErr) throw lastBusyErr;
    throw new HttpError(404, `Area "${input.city}" was not found on OpenStreetMap. Try the main city name (e.g. "Indore").`, "AREA_NOT_FOUND");
  }

  const osmLeadMap = await DiscoveryRepository.knownOsmLeadMap(
    orgId,
    collected.map((c) => c.place.osmId)
  );
  const businesses = collected.map((entry) =>
    mapOsmPlace(entry, osmLeadMap.get(entry.place.osmId) ?? null, input.city, orgPackages, checkedAt, input.excludedBrands)
  );
  return { businesses, usedNominatim };
}

function applyIcpFiltering(
  places: ExploredBusiness[],
  excludeChains: boolean,
  limit: number
): { places: ExploredBusiness[]; excludedChainsCount: number; excludedChainSample: string[] } {
  const excluded = places.filter((p) => p.icp.isExcludedChain);
  const kept = excludeChains ? places.filter((p) => !p.icp.isExcludedChain) : [...places];
  kept.sort((a, b) => b.icp.conversionFitScore - a.icp.conversionFitScore || b.qualification.score - a.qualification.score);
  return {
    places: kept.slice(0, limit),
    excludedChainsCount: excluded.length,
    excludedChainSample: excluded.slice(0, 5).map((p) => p.name),
  };
}

function mergeHybridPlaces(googleList: ExploredBusiness[], osmList: ExploredBusiness[], limit: number): ExploredBusiness[] {
  const googleByName = new Map<string, ExploredBusiness>();
  for (const g of googleList) {
    const k = normKey(g.name);
    if (k && !googleByName.has(k)) googleByName.set(k, g);
  }

  const merged: ExploredBusiness[] = [];
  const consumedGoogleKeys = new Set<string>();

  for (const g of googleList) {
    merged.push(g);
    consumedGoogleKeys.add(g.id);
  }

  for (const o of osmList) {
    const match = googleByName.get(normKey(o.name));
    if (match) {
      // Enrich Google record in place with any OSM contact/hours data without adding a duplicate card.
      if (!match.openingHours && o.openingHours) match.openingHours = o.openingHours;
      if (!match.email && o.email) match.email = o.email;
      if (!match.phone && o.phone) match.phone = o.phone;
      if (!match.website && o.website) match.website = o.website;
      continue;
    }
    merged.push(o);
  }

  return merged.slice(0, limit);
}

export class ExploreService {
  static async explore(orgId: string, body: unknown) {
    const input = exploreSchema.parse(body ?? {});
    const targetCategories = resolveQueries(input.categories, input.query, input.keywords);
    const locationParts = [input.locality, input.city, input.state, input.country].filter(Boolean);
    const fullLocation = locationParts.join(", ");
    const orgPackages = await TemplatesRepository.findByOrg(orgId);
    const checkedAt = new Date().toISOString();
    const googleConfigured = MapsService.getStatus().configured;
    const primaryQuery = targetCategories[0]?.query || "business";

    if (input.source === "hybrid") {
      const [googleSettled, osmSettled] = await Promise.allSettled([
        googleConfigured
          ? MapsService.searchPlaces(orgId, {
              query: input.keywords ? `${primaryQuery} ${input.keywords}`.trim() : primaryQuery,
              city: fullLocation,
              ...(input.pageToken ? { pageToken: input.pageToken } : {}),
            })
          : Promise.resolve(null),
        collectOsmBusinesses(orgId, input, targetCategories, orgPackages, checkedAt),
      ]);

      const googleRes = googleSettled.status === "fulfilled" ? googleSettled.value : null;
      const googleErr =
        googleSettled.status === "rejected"
          ? googleSettled.reason instanceof Error
            ? googleSettled.reason.message
            : "Google Places unavailable"
          : null;

      const googleBusinesses = googleRes
        ? googleRes.places.map((p) => mapGooglePlace(p, primaryQuery, input.city, orgPackages, checkedAt, input.excludedBrands))
        : [];
      const osmData = osmSettled.status === "fulfilled" ? osmSettled.value : null;
      const osmBusinesses = osmData?.businesses ?? [];

      if (googleBusinesses.length === 0 && osmBusinesses.length === 0) {
        if (osmSettled.status === "rejected") throw osmSettled.reason;
      }

      const rawMerged = mergeHybridPlaces(googleBusinesses, osmBusinesses, Math.min(100, input.limit * 2));
      const filtered = applyIcpFiltering(rawMerged, input.excludeChains, input.limit);
      const googleWorked = googleBusinesses.length > 0;
      const notices: string[] = [];
      if (googleErr) notices.push(`Google Places skipped (${googleErr}); serving OpenStreetMap + Website & AI pipeline.`);
      if (osmData?.usedNominatim) notices.push("OSM expanded via bounded Nominatim tags + v0.6 metadata.");

      return {
        provider: "hybrid" as const,
        providerLabel: googleWorked
          ? "Hybrid Live (Google Places + OpenStreetMap + Website Audit)"
          : "Hybrid Live (OpenStreetMap Tags + Website & AI Ready)",
        attribution: googleWorked ? `Results from Google Maps & ${OSM_ATTRIBUTION}` : OSM_ATTRIBUTION,
        fallbackNotice: notices.length > 0 ? notices.join(" ") : null,
        capabilities: {
          osm: osmBusinesses.length > 0,
          google: googleWorked,
          googleCount: googleBusinesses.length,
          osmCount: osmBusinesses.length,
          aiReady: hasConfiguredLiveLlm(),
          websiteEnrichment: true,
        },
        excludedChainsCount: filtered.excludedChainsCount,
        excludedChainSample: filtered.excludedChainSample,
        places: filtered.places,
        categories: buildCategorySummaries(filtered.places),
        nextPageToken: googleRes?.nextPageToken ?? null,
        totalFound: filtered.places.length,
        limit: input.limit,
      };
    }

    const resolvedSource: "osm" | "google" =
      input.source === "google" ? "google" : input.source === "osm" ? "osm" : googleConfigured ? "google" : "osm";

    let fallbackNotice: string | null = null;
    if (resolvedSource === "google") {
      try {
        const googleRes = await MapsService.searchPlaces(orgId, {
          query: input.keywords ? `${primaryQuery} ${input.keywords}`.trim() : primaryQuery,
          city: fullLocation,
          ...(input.pageToken ? { pageToken: input.pageToken } : {}),
        });
        const rawGoogle = googleRes.places.map((p) =>
          mapGooglePlace(p, primaryQuery, input.city, orgPackages, checkedAt, input.excludedBrands)
        );
        const filtered = applyIcpFiltering(rawGoogle, input.excludeChains, input.limit);
        return {
          provider: "google" as const,
          providerLabel: "Google Places API (New)",
          attribution: "Results from Google Maps",
          fallbackNotice: null,
          capabilities: {
            osm: false,
            google: true,
            googleCount: filtered.places.length,
            osmCount: 0,
            aiReady: hasConfiguredLiveLlm(),
            websiteEnrichment: true,
          },
          excludedChainsCount: filtered.excludedChainsCount,
          excludedChainSample: filtered.excludedChainSample,
          places: filtered.places,
          categories: buildCategorySummaries(filtered.places),
          nextPageToken: googleRes.nextPageToken,
          totalFound: filtered.places.length,
          limit: input.limit,
        };
      } catch (err) {
        if (input.source === "google") throw err;
        fallbackNotice =
          err instanceof HttpError
            ? `${err.message} Switched automatically to OpenStreetMap (free).`
            : "Google Places unavailable; switched automatically to OpenStreetMap (free).";
      }
    }

    const { businesses, usedNominatim } = await collectOsmBusinesses(orgId, input, targetCategories, orgPackages, checkedAt);
    const filtered = applyIcpFiltering(businesses, input.excludeChains, input.limit);
    if (!fallbackNotice && usedNominatim) {
      fallbackNotice = "Overpass was busy; loaded free OpenStreetMap results via Nominatim/Photon fallback.";
    }

    return {
      provider: "osm" as const,
      providerLabel: usedNominatim ? "OpenStreetMap (Nominatim Tags)" : "OpenStreetMap (Overpass)",
      attribution: OSM_ATTRIBUTION,
      fallbackNotice,
      capabilities: {
        osm: true,
        google: false,
        googleCount: 0,
        osmCount: filtered.places.length,
        aiReady: hasConfiguredLiveLlm(),
        websiteEnrichment: true,
      },
      excludedChainsCount: filtered.excludedChainsCount,
      excludedChainSample: filtered.excludedChainSample,
      places: filtered.places,
      categories: buildCategorySummaries(filtered.places),
      nextPageToken: null,
      totalFound: filtered.places.length,
      limit: input.limit,
    };
  }

  /**
   * Live SSRF-guarded website audit + contact/WhatsApp extractor + AI outreach pitch for a discovered website.
   * Never fabricates missing contacts; returns only verified HTML observations.
   */
  static async enrichPreview(body: unknown) {
    const input = enrichPreviewSchema.parse(body ?? {});
    let targetUrl: URL;
    try {
      targetUrl = validateAuditUrl(input.website);
    } catch (err) {
      throw new HttpError(400, err instanceof UnsafeAuditUrlError ? err.message : "Invalid website URL", "UNSAFE_URL");
    }

    // Cache homepage HTML from audit so contact extraction does not fetch the same page twice.
    const pageCache = new Map<string, Awaited<ReturnType<typeof safeGet>>>();
    const cachedFetch = async (url: URL) => {
      const key = url.toString();
      if (!pageCache.has(key)) {
        pageCache.set(key, await safeGet(url, { timeoutMs: 5000, maxBytes: 512 * 1024 }));
      }
      return pageCache.get(key)!;
    };

    const audit = await runBackendWebsiteAudit({ website: targetUrl.toString() }, { fetchPage: cachedFetch });
    const contacts: FoundContact[] = [];
    const seenContact = new Set<string>();

    if (audit.dataMode === "live_html") {
      const fetchHtml = async (startUrl: URL, timeoutMs = 4000): Promise<{ url: URL; html: string } | null> => {
        let cur = startUrl;
        for (let hop = 0; hop <= 3; hop++) {
          const key = cur.toString();
          const res =
            pageCache.get(key) ??
            (await safeGet(cur, { timeoutMs, maxBytes: 512 * 1024 }).catch(() => null));
          if (!res) return null;
          if (res.status >= 300 && res.status < 400 && res.location) {
            cur = validateAuditUrl(new URL(res.location, cur).toString());
            continue;
          }
          if (res.status >= 400) return null;
          return { url: cur, html: res.body };
        }
        return null;
      };

      const home = await fetchHtml(targetUrl).catch(() => null);
      if (home) {
        for (const c of extractContacts(home.html)) {
          const key = `${c.kind}:${c.value}`;
          if (!seenContact.has(key)) {
            seenContact.add(key);
            contacts.push(c);
          }
        }
        const contactPage = findContactPage(home.html, home.url);
        if (contactPage) {
          const sub = await fetchHtml(contactPage, 3000).catch(() => null);
          if (sub) {
            for (const c of extractContacts(sub.html)) {
              const key = `${c.kind}:${c.value}`;
              if (!seenContact.has(key)) {
                seenContact.add(key);
                contacts.push(c);
              }
            }
          }
        }
      }
    }

    const fallbackSummary =
      audit.dataMode === "live_html"
        ? `Live audit scored ${audit.overallScore}/100 (Performance ${audit.performanceScore}, SEO ${audit.seoScore}, Mobile ${audit.mobileScore}; stack: ${audit.detectedTech}). ${audit.issues[0]?.title ?? "Review digital lead capture."}`
        : `Website could not be reached (${audit.issues[0]?.detail ?? "unreachable"}) — pitch modern hosting & mobile-first rebuild.`;

    const ai = await runOptionalLlmNarrative({
      agentName: "AgencyOS Hybrid Prospector",
      role: "B2B Digital Sales Advisor",
      inputPayload: {
        business: input.name ?? targetUrl.hostname,
        category: input.category ?? "Local Business",
        city: input.city ?? "",
        overallScore: audit.overallScore,
        mobileScore: audit.mobileScore,
        seoScore: audit.seoScore,
        detectedTech: audit.detectedTech,
        issues: audit.issues.slice(0, 4).map((i) => i.title),
        contactsFoundCount: contacts.length,
      },
      fallbackSummary,
    });

    return {
      website: targetUrl.toString(),
      audit,
      contacts: contacts.slice(0, 8),
      aiPitch: ai.summary,
      aiMetrics: ai.metrics,
      checkedAt: new Date().toISOString(),
    };
  }

  static async saveBulk(orgId: string, body: unknown, actor: Actor) {
    const { items } = bulkSaveSchema.parse(body ?? {});
    let created = 0;
    let duplicates = 0;
    let errors = 0;
    const results: Array<{ id: string; status: "created" | "duplicate" | "error"; leadId?: string; error?: string }> = [];

    for (const item of items) {
      try {
        const isGoogle = item.source === "Google Places";
        const lead = await LeadsService.createLead(
          isGoogle
            ? {
                businessName: item.name,
                category: item.category ?? undefined,
                city: item.city ?? undefined,
                googlePlaceId: item.googlePlaceId ?? item.id,
                source: "Google Places",
                sourceAttribution: item.sourceAttribution ?? "Google Maps discovery",
              }
            : {
                businessName: item.name,
                category: item.category ?? undefined,
                city: item.city ?? undefined,
                address: item.address ?? undefined,
                phone: item.phone ?? undefined,
                email: item.email ?? undefined,
                website: item.website ?? undefined,
                osmId: item.osmId ?? (item.id.includes("/") ? item.id : undefined),
                source: "OpenStreetMap",
                sourceAttribution: item.sourceAttribution ?? OSM_ATTRIBUTION,
              },
          orgId,
          actor
        );
        created++;
        results.push({ id: item.id, status: "created", leadId: lead.leadId });
      } catch (err) {
        if (err instanceof HttpError && err.code === "DUPLICATE_LEAD") {
          duplicates++;
          results.push({ id: item.id, status: "duplicate", leadId: (err.details as { duplicateOf?: string } | undefined)?.duplicateOf });
        } else {
          errors++;
          results.push({ id: item.id, status: "error", error: err instanceof Error ? err.message : "Failed" });
        }
      }
    }

    return { created, duplicates, errors, results };
  }

  static async getDirectory(orgId: string, categorySlug?: string) {
    const [{ leads }, packages] = await Promise.all([
      LeadsRepository.findByOrg(orgId, { limit: 500 }),
      TemplatesRepository.findByOrg(orgId),
    ]);

    const categoryStats = INDUSTRY_CATALOG.map((spec) => {
      const matching = leads.filter((l) => {
        const cat = (l.category ?? "").toLowerCase();
        return cat === spec.slug || cat === spec.label.toLowerCase() || spec.keywords.some((k) => cat.includes(k));
      });
      return {
        slug: spec.slug,
        label: spec.label,
        defaultQuery: spec.defaultQuery,
        subcategories: spec.subcategories,
        pinColor: spec.pinColor,
        total: matching.length,
        qualified: matching.filter((l) => ["Qualified", "Interested", "Meeting", "Requirements", "Proposal", "Negotiation"].includes(l.stage)).length,
        uncontacted: matching.filter((l) => l.stage === "Prospect").length,
        converted: matching.filter((l) => l.stage === "Won").length,
      };
    });

    const selectedSpec = categorySlug ? findIndustryBySlugOrQuery(categorySlug) : null;
    const filteredLeads = selectedSpec
      ? leads.filter((l) => {
          const cat = (l.category ?? "").toLowerCase();
          return (
            cat === selectedSpec.slug ||
            cat === selectedSpec.label.toLowerCase() ||
            selectedSpec.keywords.some((k) => cat.includes(k))
          );
        })
      : leads;

    const services = matchServicePackages(selectedSpec, selectedSpec?.label ?? null, packages, true);

    return {
      categories: categoryStats,
      selectedCategory: selectedSpec
        ? { slug: selectedSpec.slug, label: selectedSpec.label, defaultQuery: selectedSpec.defaultQuery, subcategories: selectedSpec.subcategories }
        : null,
      leads: filteredLeads.slice(0, 100).map((l) => ({
        leadId: l.leadId,
        businessName: l.businessName,
        category: l.category,
        city: l.city ?? null,
        address: l.address ?? null,
        phone: l.phone ?? null,
        email: l.email ?? null,
        website: l.website ?? null,
        stage: l.stage,
        opportunityScore: l.opportunityScore ?? null,
        source: l.source ?? null,
        createdAt: l.createdAt,
      })),
      serviceRecommendations: services,
    };
  }
}

function resolveQueries(
  categories?: string[],
  query?: string,
  keywords?: string
): Array<{ slug: string | null; label: string; query: string }> {
  const items: Array<{ slug: string | null; label: string; query: string }> = [];
  if (categories && categories.length > 0) {
    for (const c of categories) {
      const spec = findIndustryBySlugOrQuery(c);
      if (spec) {
        items.push({ slug: spec.slug, label: spec.label, query: spec.defaultQuery });
      } else {
        items.push({ slug: null, label: c, query: c });
      }
    }
  }
  if (query && query.trim().length >= 2) {
    const spec = findIndustryBySlugOrQuery(query);
    if (!items.some((i) => i.query.toLowerCase() === query.trim().toLowerCase())) {
      items.push({ slug: spec?.slug ?? null, label: spec?.label ?? query.trim(), query: query.trim() });
    }
  }
  if (items.length === 0) {
    const fallback = keywords?.trim() || "gym";
    const spec = findIndustryBySlugOrQuery(fallback);
    items.push({ slug: spec?.slug ?? null, label: spec?.label ?? fallback, query: fallback });
  }
  return items;
}

function buildCategorySummaries(places: ExploredBusiness[]): CategorySummary[] {
  const grouped = new Map<string, CategorySummary>();
  for (const p of places) {
    const key = p.categorySlug ?? p.categoryLabel;
    const spec = findIndustryBySlugOrQuery(p.categorySlug ?? p.categoryLabel);
    const cur = grouped.get(key) ?? {
      slug: p.categorySlug ?? key.toLowerCase().replace(/\s+/g, "-"),
      label: p.categoryLabel,
      count: 0,
      savedCount: 0,
      pinColor: spec?.pinColor ?? "#3B82F6",
    };
    cur.count++;
    if (p.alreadyLead) cur.savedCount++;
    grouped.set(key, cur);
  }
  return Array.from(grouped.values());
}
