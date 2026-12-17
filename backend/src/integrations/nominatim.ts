import { OSM_ATTRIBUTION, areaName, tagsFor, type OsmPlace } from "./overpass.js";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const PHOTON_URL = "https://photon.komoot.io/api/";
const OSM_NODES_URL = "https://api.openstreetmap.org/api/0.6/nodes.json";
const OSM_MAP_URL = "https://api.openstreetmap.org/api/0.6/map.json";
const USER_AGENT = "AgencyOS-discovery/1.0";

export const nominatimDeps: { fetch: typeof fetch } = { fetch: (...args) => fetch(...args) };

const NON_BUSINESS_CLASSES = new Set([
  "highway",
  "railway",
  "boundary",
  "waterway",
  "landuse",
  "natural",
  "place",
  "aeroway",
]);

interface CityGeoInfo {
  viewbox: string;
  center: { lat: number; lng: number };
  commercialTiles: string[];
  expiresAt: number;
}

const KNOWN_CITY_GEO: Record<string, Omit<CityGeoInfo, "expiresAt">> = {
  indore: {
    viewbox: "75.7082,22.8804,76.0282,22.5604",
    center: { lat: 22.7196, lng: 75.8577 },
    commercialTiles: ["75.884,22.742,75.902,22.760", "75.872,22.716,75.890,22.732"],
  },
  delhi: {
    viewbox: "77.00,28.78,77.35,28.42",
    center: { lat: 28.6139, lng: 77.209 },
    commercialTiles: ["77.209,28.625,77.227,28.640"],
  },
  "new delhi": {
    viewbox: "77.10,28.68,77.30,28.52",
    center: { lat: 28.6139, lng: 77.209 },
    commercialTiles: ["77.209,28.625,77.227,28.640"],
  },
  mumbai: {
    viewbox: "72.77,19.27,72.98,18.89",
    center: { lat: 19.076, lng: 72.8777 },
    commercialTiles: ["72.820,19.052,72.838,19.068"],
  },
  bengaluru: {
    viewbox: "77.46,13.14,77.78,12.83",
    center: { lat: 12.9716, lng: 77.5946 },
    commercialTiles: ["77.595,12.968,77.613,12.984"],
  },
  bangalore: {
    viewbox: "77.46,13.14,77.78,12.83",
    center: { lat: 12.9716, lng: 77.5946 },
    commercialTiles: ["77.595,12.968,77.613,12.984"],
  },
  bhopal: {
    viewbox: "77.32,23.34,77.52,23.16",
    center: { lat: 23.2599, lng: 77.4126 },
    commercialTiles: ["77.424,23.225,77.442,23.241"],
  },
  pune: {
    viewbox: "73.73,18.64,73.98,18.42",
    center: { lat: 18.5204, lng: 73.8567 },
    commercialTiles: ["73.835,18.512,73.853,18.528"],
  },
  jaipur: {
    viewbox: "75.68,27.02,75.92,26.78",
    center: { lat: 26.9124, lng: 75.7873 },
    commercialTiles: ["75.792,26.906,75.810,26.922"],
  },
  hyderabad: {
    viewbox: "78.30,17.55,78.62,17.26",
    center: { lat: 17.385, lng: 78.4867 },
    commercialTiles: ["78.436,17.415,78.454,17.431"],
  },
  ahmedabad: {
    viewbox: "72.46,23.14,72.72,22.92",
    center: { lat: 23.0225, lng: 72.5714 },
    commercialTiles: ["72.552,23.022,72.570,23.038"],
  },
};

const cityGeoCache = new Map<string, CityGeoInfo>();
const tilePoiCache = new Map<string, { items: Array<{ place: OsmPlace; tags: Record<string, string> }>; expiresAt: number }>();

interface NominatimItem {
  osm_type?: "node" | "way" | "relation";
  osm_id?: number;
  class?: string;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  type?: string;
  boundingbox?: [string, string, string, string];
  address?: {
    suburb?: string;
    city?: string;
    town?: string;
    state_district?: string;
    road?: string;
    house_number?: string;
    postcode?: string;
  };
  extratags?: Record<string, string>;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_type?: "N" | "W" | "R" | "node" | "way" | "relation";
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
    postcode?: string;
  };
}

interface CgimapElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
}

function cleanUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const first = raw.split(";")[0]?.trim();
  if (!first) return undefined;
  const candidate = /^https?:\/\//i.test(first) ? first : `https://${first}`;
  try {
    const u = new URL(candidate);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString().slice(0, 500) : undefined;
  } catch {
    return undefined;
  }
}

function cleanEmail(raw?: string): string | undefined {
  const first = raw?.split(";")[0]?.trim();
  return first && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(first) && first.length <= 254 ? first : undefined;
}

function cleanPhone(tags: Record<string, string>): string | undefined {
  const raw = tags.phone ?? tags["contact:phone"] ?? tags["contact:mobile"] ?? tags.mobile;
  const first = raw?.split(";")[0]?.trim();
  return first ? first.slice(0, 40) : undefined;
}

function mapPhotonType(raw?: string): "node" | "way" | "relation" | null {
  if (raw === "N" || raw === "node") return "node";
  if (raw === "W" || raw === "way") return "way";
  if (raw === "R" || raw === "relation") return "relation";
  return null;
}

const QUERY_SYNONYMS: Record<string, readonly string[]> = {
  gym: ["[leisure=fitness_centre]", "gym", "fitness"],
  restaurant: ["[amenity=restaurant]", "[amenity=cafe]"],
  cafe: ["[amenity=cafe]", "coffee"],
  clinic: ["[amenity=clinic]", "[amenity=dentist]"],
  salon: ["[shop=beauty]", "[shop=hairdresser]"],
  jewellery: ["[shop=jewelry]", "jewellery"],
  electronics: ["[shop=electronics]", "[shop=mobile_phone]"],
  "real estate": ["[office=estate_agent]", "real estate"],
  coaching: ["[amenity=school]", "coaching"],
  manufacturer: ["[office=company]", "industrial"],
};

async function resolveCityGeo(city: string): Promise<CityGeoInfo | null> {
  const key = areaName(city).toLowerCase();
  const known = KNOWN_CITY_GEO[key];
  if (known) return { ...known, expiresAt: Date.now() + 60 * 60 * 1000 };

  const cached = cityGeoCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached;

  try {
    const url = new URL(NOMINATIM_URL);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("q", city);
    url.searchParams.set("limit", "1");

    const res = await nominatimDeps.fetch(url.toString(), {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(4_500),
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as unknown;
    if (!Array.isArray(raw) || raw.length === 0) return null;

    const first = raw[0] as NominatimItem;
    const bb = first.boundingbox;
    if (!Array.isArray(bb) || bb.length !== 4) return null;
    const lat = first.lat ? Number(first.lat) : NaN;
    const lng = first.lon ? Number(first.lon) : NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

    const tile = `${(lng - 0.009).toFixed(4)},${(lat - 0.008).toFixed(4)},${(lng + 0.009).toFixed(4)},${(lat + 0.008).toFixed(4)}`;
    const info: CityGeoInfo = {
      viewbox: `${bb[2]},${bb[1]},${bb[3]},${bb[0]}`,
      center: { lat, lng },
      commercialTiles: [tile],
      expiresAt: Date.now() + 10 * 60 * 1000,
    };
    if (cityGeoCache.size >= 100) {
      const oldest = cityGeoCache.keys().next().value;
      if (oldest) cityGeoCache.delete(oldest);
    }
    cityGeoCache.set(key, info);
    return info;
  } catch {
    return null;
  }
}

async function queryNominatim(q: string, limit: number, viewbox?: string): Promise<OsmPlace[]> {
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("q", q);
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("extratags", "1");
  url.searchParams.set("limit", String(Math.min(Math.max(limit, 1), 50)));
  if (viewbox) {
    url.searchParams.set("viewbox", viewbox);
    url.searchParams.set("bounded", "1");
  }

  try {
    const res = await nominatimDeps.fetch(url.toString(), {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(5_500),
    });
    if (!res.ok) return [];
    const raw = (await res.json()) as unknown;
    if (!Array.isArray(raw)) return [];

    const places: OsmPlace[] = [];
    for (const item of raw as NominatimItem[]) {
      if (!item.osm_type || !item.osm_id) continue;
      if (item.class && NON_BUSINESS_CLASSES.has(item.class)) continue;
      const name = (item.name ?? "").trim();
      if (!name) continue;

      const lat = item.lat ? Number(item.lat) : NaN;
      const lng = item.lon ? Number(item.lon) : NaN;
      const tags = item.extratags ?? {};

      places.push({
        osmId: `${item.osm_type}/${item.osm_id}`,
        name: name.slice(0, 200),
        typeLabel: item.type ? item.type.replace(/_/g, " ").slice(0, 100) : undefined,
        address: item.display_name ? item.display_name.slice(0, 300) : undefined,
        city: (item.address?.city ?? item.address?.town ?? item.address?.state_district)?.slice(0, 100),
        website: cleanUrl(tags.website ?? tags["contact:website"] ?? tags.url),
        phone: cleanPhone(tags),
        email: cleanEmail(tags.email ?? tags["contact:email"]),
        openingHours: tags.opening_hours?.trim().slice(0, 120) || undefined,
        ...(Number.isFinite(lat) && Number.isFinite(lng) ? { location: { lat, lng } } : {}),
      });
    }
    return places;
  } catch {
    return [];
  }
}

async function queryPhoton(
  query: string,
  city: string,
  limit: number,
  center?: { lat: number; lng: number }
): Promise<OsmPlace[]> {
  const url = new URL(PHOTON_URL);
  url.searchParams.set("q", `${query} ${city}`);
  url.searchParams.set("limit", String(Math.min(Math.max(limit, 1), 30)));
  if (center) {
    url.searchParams.set("lat", String(center.lat));
    url.searchParams.set("lon", String(center.lng));
  }

  try {
    const res = await nominatimDeps.fetch(url.toString(), {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { features?: PhotonFeature[] };
    if (!Array.isArray(body.features)) return [];

    const targetCity = areaName(city).toLowerCase();
    const places: OsmPlace[] = [];
    for (const f of body.features) {
      const p = f.properties;
      const osmType = mapPhotonType(p?.osm_type);
      if (!p || !osmType || !p.osm_id || !p.name) continue;
      if (p.osm_key && NON_BUSINESS_CLASSES.has(p.osm_key)) continue;

      const areaMeta = [p.city, p.county, p.district, p.state].filter(Boolean).join(" ").toLowerCase();
      if (targetCity && areaMeta && !areaMeta.includes(targetCity)) continue;

      const coords = f.geometry?.coordinates;
      const lng = Array.isArray(coords) && typeof coords[0] === "number" ? coords[0] : NaN;
      const lat = Array.isArray(coords) && typeof coords[1] === "number" ? coords[1] : NaN;
      const street = [p.housenumber, p.street].filter(Boolean).join(" ");
      const address = [street, p.district, p.city ?? p.county, p.postcode].filter(Boolean).join(", ");

      places.push({
        osmId: `${osmType}/${p.osm_id}`,
        name: p.name.trim().slice(0, 200),
        typeLabel: p.osm_value ? p.osm_value.replace(/_/g, " ").slice(0, 100) : undefined,
        address: address ? address.slice(0, 300) : undefined,
        city: (p.city ?? p.county)?.slice(0, 100),
        ...(Number.isFinite(lat) && Number.isFinite(lng) ? { location: { lat, lng } } : {}),
      });
    }
    return places;
  } catch {
    return [];
  }
}

async function hydrateOsmNodeTags(places: OsmPlace[]): Promise<void> {
  const nodeIds = places
    .filter((p) => p.osmId.startsWith("node/") && !p.website && !p.phone && !p.email && !p.openingHours)
    .map((p) => p.osmId.slice(5))
    .slice(0, 80);

  if (nodeIds.length === 0) return;

  try {
    const res = await nominatimDeps.fetch(`${OSM_NODES_URL}?nodes=${nodeIds.join(",")}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(4_000),
    });
    if (!res.ok) return;
    const body = (await res.json()) as { elements?: Array<{ id?: number; tags?: Record<string, string> }> };
    if (!Array.isArray(body.elements)) return;

    const tagMap = new Map<string, Record<string, string>>();
    for (const el of body.elements) {
      if (el.id && el.tags) tagMap.set(`node/${el.id}`, el.tags);
    }

    for (const place of places) {
      const tags = tagMap.get(place.osmId);
      if (!tags) continue;
      if (!place.website) place.website = cleanUrl(tags.website ?? tags["contact:website"] ?? tags.url);
      if (!place.phone) place.phone = cleanPhone(tags);
      if (!place.email) place.email = cleanEmail(tags.email ?? tags["contact:email"]);
      if (!place.openingHours) place.openingHours = tags.opening_hours?.trim().slice(0, 120) || undefined;
    }
  } catch {
    // Non-fatal
  }
}

/**
 * Fallback 3: Official OpenStreetMap API v0.6 cgimap commercial-hub tiles (`/api/0.6/map.json`).
 * Invoked only when both Overpass mirrors AND Nominatim/Photon fail or rate-limit (e.g. HTTP 629 / 502).
 */
async function queryOsmCgimapTiles(query: string, city: string, geo: CityGeoInfo | null): Promise<OsmPlace[]> {
  if (!geo || geo.commercialTiles.length === 0) return [];
  const wanted = tagsFor(query);
  const queryNeedle = query.trim().toLowerCase();
  const cityLabel = areaName(city);
  const out: OsmPlace[] = [];

  for (const bbox of geo.commercialTiles.slice(0, 2)) {
    let cached = tilePoiCache.get(bbox);
    if (!cached || cached.expiresAt <= Date.now()) {
      try {
        const res = await nominatimDeps.fetch(`${OSM_MAP_URL}?bbox=${bbox}`, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          signal: AbortSignal.timeout(7_500),
        });
        if (!res.ok) continue;
        const body = (await res.json()) as { elements?: CgimapElement[] };
        if (!Array.isArray(body.elements)) continue;

        const nodeCoords = new Map<number, { lat: number; lng: number }>();
        for (const el of body.elements) {
          if (el.type === "node" && typeof el.lat === "number" && typeof el.lon === "number") {
            nodeCoords.set(el.id, { lat: el.lat, lng: el.lon });
          }
        }

        const parsed: Array<{ place: OsmPlace; tags: Record<string, string> }> = [];
        for (const el of body.elements) {
          if (el.type !== "node" && el.type !== "way") continue;
          const t = el.tags;
          if (!t || !t.name?.trim()) continue;
          const bizType = t.leisure ?? t.amenity ?? t.shop ?? t.office ?? t.healthcare ?? t.tourism ?? t.craft ?? t.sport;
          if (!bizType) continue;
          if (t.disused === "yes" || t.abandoned === "yes" || t.opening_hours === "closed") continue;

          const loc =
            typeof el.lat === "number" && typeof el.lon === "number"
              ? { lat: el.lat, lng: el.lon }
              : el.nodes?.length
                ? nodeCoords.get(el.nodes[0])
                : undefined;

          const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
          const address = [street, t["addr:suburb"], t["addr:city"] ?? cityLabel, t["addr:postcode"]].filter(Boolean).join(", ");
          parsed.push({
            tags: t,
            place: {
              osmId: `${el.type}/${el.id}`,
              name: t.name.trim().slice(0, 200),
              typeLabel: bizType.replace(/_/g, " ").slice(0, 100),
              address: address ? address.slice(0, 300) : undefined,
              city: t["addr:city"]?.trim().slice(0, 100) || cityLabel,
              website: cleanUrl(t.website ?? t["contact:website"] ?? t.url),
              phone: cleanPhone(t),
              email: cleanEmail(t.email ?? t["contact:email"]),
              openingHours: t.opening_hours?.trim().slice(0, 120) || undefined,
              ...(loc ? { location: loc } : {}),
            },
          });
        }
        cached = { items: parsed, expiresAt: Date.now() + 10 * 60 * 1000 };
        tilePoiCache.set(bbox, cached);
      } catch {
        continue;
      }
    }

    for (const item of cached.items) {
      const tagHit = wanted ? wanted.some(([k, v]) => item.tags[k] === v) : false;
      const nameHit =
        item.place.name.toLowerCase().includes(queryNeedle) ||
        (queryNeedle === "gym" && /fitness|yoga|crossfit|workout|sports/i.test(`${item.place.name} ${item.place.typeLabel ?? ""}`)) ||
        (queryNeedle === "restaurant" && /cafe|coffee|bakery|hotel|dhaba|kitchen/i.test(`${item.place.name} ${item.place.typeLabel ?? ""}`));
      if (tagHit || nameHit) out.push(item.place);
    }
  }
  return out;
}

/**
 * Free OpenStreetMap multi-tier discovery:
 * 1) Nominatim (polite max-2 queries with cached/known viewbox),
 * 2) Photon (3s fast timeout),
 * 3) OSM API v0.6 cgimap commercial-hub tiles when mirrors/CDN rate-limit,
 * plus OSM v0.6 node tag hydration.
 */
export async function searchNominatim(query: string, city: string, limit = 50): Promise<{ attribution: string; places: OsmPlace[] }> {
  const key = query.trim().toLowerCase();
  const terms = QUERY_SYNONYMS[key] ?? [query.trim()];
  const geo = await resolveCityGeo(city);
  const cap = Math.min(Math.max(limit, 20), 50);

  const primaryNomTerms = terms.slice(0, 2);
  const plainTerms = terms.filter((t) => !t.startsWith("[")).slice(0, 1);

  const nomResults: OsmPlace[] = [];
  for (const term of primaryNomTerms) {
    const qStr = term.startsWith("[") || geo?.viewbox ? term : `${term} in ${city}`;
    const list = await queryNominatim(qStr, cap, geo?.viewbox);
    nomResults.push(...list);
  }

  const photonResults = plainTerms.length > 0 ? await queryPhoton(plainTerms[0], city, 25, geo?.center) : [];
  let combined = [...nomResults, ...photonResults];

  if (combined.length === 0) {
    combined = await queryOsmCgimapTiles(query, city, geo);
  }

  const byId = new Map<string, OsmPlace>();
  const seenNames = new Set<string>();
  for (const p of combined) {
    if (byId.has(p.osmId)) continue;
    const normName = p.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (normName && seenNames.has(normName)) continue;
    byId.set(p.osmId, p);
    if (normName) seenNames.add(normName);
  }

  const results = Array.from(byId.values()).slice(0, limit);
  await hydrateOsmNodeTags(results);
  return { attribution: OSM_ATTRIBUTION, places: results };
}
