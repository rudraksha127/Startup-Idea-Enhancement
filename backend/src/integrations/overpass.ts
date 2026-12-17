import { HttpError } from "../common/http-error.js";

/**
 * OpenStreetMap business search through the public Overpass API (free, no key).
 *
 * Data is © OpenStreetMap contributors, available under the Open Database License (ODbL); it may
 * be stored with that attribution. Fair use: one request per saved search per day, sequential,
 * with a generic User-Agent. OVERPASS_URL can point at another Overpass instance.
 */
export const OSM_ATTRIBUTION = "© OpenStreetMap contributors (ODbL)";
/** Public Overpass instances that allow general use (wiki.openstreetmap.org/wiki/Overpass_API). */
const DEFAULT_URLS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"];
const USER_AGENT = "AgencyOS-discovery/1.0";
const MAX_RESULTS = 500;
/** Error code for temporary failures (rate limit, timeout, unreachable): the run is retried later. */
export const OSM_BUSY = "OSM_BUSY";

export interface OsmPlace {
  /** "node/123", "way/456" or "relation/789". */
  osmId: string;
  name: string;
  /** Human label of the matched category, e.g. "dentist". */
  typeLabel?: string;
  address?: string;
  city?: string;
  website?: string;
  phone?: string;
  email?: string;
  openingHours?: string;
  /** Coordinates from Overpass node lat/lon or `out center` for ways/relations. */
  location?: { lat: number; lng: number };
}

/** Overridable in tests. */
export const overpassDeps: { fetch: typeof fetch } = { fetch: (...args) => fetch(...args) };

type Tag = readonly [key: string, value: string];

/**
 * Common business types → OpenStreetMap tags. Matched on words of the saved query; anything not
 * listed falls back to a business-name search. Deterministic: no model decides what is searched.
 */
const CATEGORY_TAGS: ReadonlyArray<{ words: readonly string[]; tags: readonly Tag[] }> = [
  { words: ["dentist", "dental"], tags: [["amenity", "dentist"], ["healthcare", "dentist"]] },
  { words: ["clinic", "doctor", "physician"], tags: [["amenity", "clinic"], ["amenity", "doctors"], ["healthcare", "clinic"], ["healthcare", "doctor"]] },
  { words: ["hospital", "nursing home"], tags: [["amenity", "hospital"]] },
  { words: ["pharmacy", "chemist", "medical store"], tags: [["amenity", "pharmacy"], ["shop", "chemist"]] },
  { words: ["physiotherapy", "physiotherapist"], tags: [["healthcare", "physiotherapist"]] },
  { words: ["restaurant", "dhaba"], tags: [["amenity", "restaurant"]] },
  { words: ["cafe", "coffee"], tags: [["amenity", "cafe"]] },
  { words: ["fast food"], tags: [["amenity", "fast_food"]] },
  { words: ["bakery", "cake"], tags: [["shop", "bakery"], ["shop", "pastry"]] },
  { words: ["sweet", "mithai"], tags: [["shop", "confectionery"], ["shop", "pastry"]] },
  { words: ["hotel", "lodge", "guest house", "homestay"], tags: [["tourism", "hotel"], ["tourism", "guest_house"], ["tourism", "motel"]] },
  { words: ["gym", "fitness", "crossfit", "personal training"], tags: [["leisure", "fitness_centre"]] },
  { words: ["sports academy"], tags: [["leisure", "sports_centre"]] },
  { words: ["yoga"], tags: [["leisure", "fitness_centre"], ["sport", "yoga"]] },
  { words: ["diagnostic", "laboratory", "pathology", "lab"], tags: [["healthcare", "laboratory"], ["amenity", "clinic"]] },
  { words: ["eye clinic", "ophthalmologist", "eye hospital"], tags: [["healthcare", "optometrist"], ["amenity", "clinic"]] },
  { words: ["skin clinic", "dermatologist", "wellness"], tags: [["healthcare", "centre"], ["amenity", "clinic"]] },
  { words: ["cloud kitchen"], tags: [["amenity", "fast_food"], ["amenity", "restaurant"]] },
  { words: ["resort"], tags: [["tourism", "resort"], ["tourism", "hotel"]] },
  { words: ["salon", "parlour", "parlor", "beauty", "hairdresser", "barber", "nail studio", "hair studio", "makeup"], tags: [["shop", "hairdresser"], ["shop", "beauty"]] },
  { words: ["spa", "massage"], tags: [["leisure", "spa"], ["shop", "massage"]] },
  { words: ["school"], tags: [["amenity", "school"]] },
  { words: ["coaching", "tuition", "institute", "academy", "classes", "training", "skill development", "college"], tags: [["amenity", "college"], ["amenity", "training"], ["office", "educational_institution"]] },
  { words: ["driving school"], tags: [["amenity", "driving_school"]] },
  { words: ["kindergarten", "preschool", "play school", "playschool"], tags: [["amenity", "kindergarten"]] },
  { words: ["real estate", "property", "estate agent", "builder", "developer", "rental"], tags: [["office", "estate_agent"], ["office", "property_management"]] },
  { words: ["lawyer", "advocate", "legal"], tags: [["office", "lawyer"]] },
  { words: ["accountant", "chartered accountant", "ca firm", "tax consultant"], tags: [["office", "accountant"], ["office", "tax_advisor"]] },
  { words: ["insurance"], tags: [["office", "insurance"]] },
  { words: ["architect"], tags: [["office", "architect"]] },
  { words: ["travel", "tour"], tags: [["shop", "travel_agency"], ["office", "travel_agent"]] },
  { words: ["jewellery", "jewelry", "jeweller", "jeweler", "gold", "diamond", "watch", "luxury"], tags: [["shop", "jewelry"], ["shop", "watches"]] },
  { words: ["clothes", "clothing", "boutique", "garment", "fashion"], tags: [["shop", "clothes"], ["shop", "boutique"]] },
  { words: ["shoe", "footwear"], tags: [["shop", "shoes"]] },
  { words: ["furniture", "home decor", "interior"], tags: [["shop", "furniture"], ["shop", "interior_decoration"]] },
  { words: ["electronics", "appliance"], tags: [["shop", "electronics"], ["shop", "appliance"]] },
  { words: ["mobile", "phone shop"], tags: [["shop", "mobile_phone"]] },
  { words: ["computer", "laptop"], tags: [["shop", "computer"]] },
  { words: ["manufacturer", "industrial", "engineering", "wholesaler", "distributor", "logistics"], tags: [["office", "company"], ["industrial", "factory"], ["office", "logistics"]] },
  { words: ["car dealer", "car showroom", "showroom"], tags: [["shop", "car"], ["shop", "motorcycle"]] },
  { words: ["car repair", "garage", "mechanic", "service center", "service centre"], tags: [["shop", "car_repair"], ["shop", "motorcycle_repair"]] },
  { words: ["optician", "optical", "eyewear"], tags: [["shop", "optician"]] },
  { words: ["veterinary", "vet", "pet"], tags: [["amenity", "veterinary"], ["shop", "pet"]] },
  { words: ["supermarket", "grocery", "kirana", "general store"], tags: [["shop", "supermarket"], ["shop", "convenience"]] },
  { words: ["hardware"], tags: [["shop", "hardware"], ["shop", "doityourself"]] },
  { words: ["florist", "flower"], tags: [["shop", "florist"]] },
  { words: ["book", "stationery"], tags: [["shop", "books"], ["shop", "stationery"]] },
  { words: ["photo", "studio", "photographer"], tags: [["shop", "photo"], ["craft", "photographer"]] },
  { words: ["printing", "printer"], tags: [["shop", "copyshop"], ["craft", "printer"]] },
  { words: ["tailor"], tags: [["craft", "tailor"], ["shop", "tailor"]] },
  { words: ["interior"], tags: [["shop", "interior_decoration"]] },
  { words: ["event", "wedding", "banquet", "marriage hall"], tags: [["amenity", "events_venue"], ["amenity", "conference_centre"]] },
  { words: ["laundry", "dry clean"], tags: [["shop", "laundry"], ["shop", "dry_cleaning"]] },
];

const BUSINESS_KEYS = ["shop", "amenity", "office", "craft", "healthcare", "leisure", "tourism"];

/** Letters (any script), digits, spaces and hyphens only: safe inside an Overpass regex. */
export function cleanQuery(query: string): string {
  return query
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N} -]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

/** The area searched: the last comma part ("Vijay Nagar, Indore" → "Indore"), quotes removed. */
export function areaName(city: string): string {
  const parts = city.split(",").map((p) => p.trim()).filter(Boolean);
  return (parts[parts.length - 1] ?? city).replace(/["\\\n\r]/g, "").slice(0, 80);
}

/** Tags for the query, or null when the query is not a known business type (name search). */
export function tagsFor(query: string): Tag[] | null {
  const q = ` ${cleanQuery(query).toLowerCase()} `;
  const tags: Tag[] = [];
  for (const c of CATEGORY_TAGS) {
    if (c.words.some((w) => q.includes(` ${w} `) || q.includes(` ${w}s `) || q.includes(` ${w}es `))) tags.push(...c.tags);
  }
  if (!tags.length) return null;
  return tags.filter((t, i) => tags.findIndex((u) => u[0] === t[0] && u[1] === t[1]) === i);
}

export function buildOverpassQuery(query: string, city: string): string {
  const area = areaName(city);
  const tags = tagsFor(query);
  const filters = tags
    ? tags.map(([k, v]) => `  nwr(area.c)["${k}"="${v}"]["name"];`)
    : [`  nwr(area.c)["name"~"${cleanQuery(query)}",i][~"^(${BUSINESS_KEYS.join("|")})$"~"."];`];
  return [
    "[out:json][timeout:50];",
    `(area["boundary"="administrative"]["name"="${area}"];area["boundary"="administrative"]["name:en"="${area}"];)->.c;`,
    ".c out ids;",
    "(",
    ...filters,
    ");",
    `out center tags ${MAX_RESULTS};`,
  ].join("\n");
}

interface OverpassElement {
  type: string;
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

function firstValue(v: string | undefined): string | undefined {
  const first = v?.split(";")[0]?.trim();
  return first ? first : undefined;
}

function websiteOf(tags: Record<string, string>): string | undefined {
  const raw = firstValue(tags.website ?? tags["contact:website"] ?? tags.url);
  if (!raw) return undefined;
  const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString().slice(0, 500) : undefined;
  } catch {
    return undefined;
  }
}

function emailOf(tags: Record<string, string>): string | undefined {
  const e = firstValue(tags.email ?? tags["contact:email"]);
  return e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254 ? e : undefined;
}

function typeLabelOf(tags: Record<string, string>, wanted: Tag[] | null): string | undefined {
  const hit = wanted?.find(([k, v]) => tags[k] === v);
  const value = hit ? hit[1] : BUSINESS_KEYS.map((k) => tags[k]).find((v) => v && v !== "yes");
  return value ? value.replace(/_/g, " ").slice(0, 100) : undefined;
}

/** Turns Overpass elements into places, in a stable order (so each day continues the list). */
export function parseOverpass(elements: OverpassElement[], query: string): { areaFound: boolean; places: OsmPlace[] } {
  const wanted = tagsFor(query);
  const areaFound = elements.some((e) => e.type === "area");
  const seen = new Set<string>();
  const places: OsmPlace[] = [];
  for (const e of elements) {
    if (e.type !== "node" && e.type !== "way" && e.type !== "relation") continue;
    const tags = e.tags ?? {};
    const name = (tags.name ?? tags["name:en"] ?? "").trim();
    if (!name) continue;
    if (tags.disused === "yes" || tags.abandoned === "yes" || tags.opening_hours === "closed") continue;
    const osmId = `${e.type}/${e.id}`;
    if (seen.has(osmId)) continue;
    seen.add(osmId);
    const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
    const address = [street, tags["addr:suburb"], tags["addr:city"], tags["addr:postcode"]].filter(Boolean).join(", ");
    const lat = typeof e.lat === "number" ? e.lat : typeof e.center?.lat === "number" ? e.center.lat : undefined;
    const lng = typeof e.lon === "number" ? e.lon : typeof e.center?.lon === "number" ? e.center.lon : undefined;
    places.push({
      osmId,
      name: name.slice(0, 200),
      typeLabel: typeLabelOf(tags, wanted),
      address: address ? address.slice(0, 300) : undefined,
      city: tags["addr:city"]?.trim().slice(0, 100) || undefined,
      website: websiteOf(tags),
      phone: firstValue(tags.phone ?? tags["contact:phone"] ?? tags["contact:mobile"] ?? tags.mobile)?.slice(0, 40),
      email: emailOf(tags),
      openingHours: tags.opening_hours?.trim().slice(0, 120) || undefined,
      ...(lat !== undefined && lng !== undefined ? { location: { lat, lng } } : {}),
    });
  }
  places.sort((a, b) => a.osmId.localeCompare(b.osmId, "en", { numeric: true }));
  return { areaFound, places };
}

/** Overpass servers to try, in order: OVERPASS_URL (comma-separated) or two public instances. */
export function overpassEndpoints(): string[] {
  const configured = (process.env.OVERPASS_URL ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter((u) => /^https?:\/\//.test(u));
  return configured.length ? configured.slice(0, 3) : DEFAULT_URLS;
}

/** One Overpass request against one server. Throws HttpError; code OSM_BUSY means "try later". */
async function queryServer(url: string, data: string, query: string, timeoutMs = 55_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await overpassDeps.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": USER_AGENT, Accept: "application/json" },
      body: new URLSearchParams({ data }).toString(),
      signal: controller.signal,
    });
    // Public servers answer 429 when rate limited and 502/503/504 when at capacity.
    if (res.status === 429 || res.status >= 500) {
      throw new HttpError(502, `OpenStreetMap search is busy (HTTP ${res.status}); it will be retried`, OSM_BUSY);
    }
    if (!res.ok) throw new HttpError(502, `OpenStreetMap search failed (HTTP ${res.status})`, "OSM_FAILED");
    let body: { elements?: OverpassElement[]; remark?: string };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      throw new HttpError(502, "OpenStreetMap server sent an error page; it will be retried", OSM_BUSY);
    }
    if (!Array.isArray(body.elements)) throw new HttpError(502, "OpenStreetMap returned an unexpected answer", "OSM_FAILED");
    if (body.remark && /runtime error|timed out|out of memory/i.test(body.remark)) {
      throw new HttpError(502, "OpenStreetMap search timed out; it will be retried", OSM_BUSY);
    }
    return parseOverpass(body.elements, query);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const timedOut = (err as Error)?.name === "AbortError";
    throw new HttpError(502, timedOut ? "OpenStreetMap search timed out; it will be retried" : "OpenStreetMap could not be reached; it will be retried", OSM_BUSY);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs a saved search. A busy server is followed by the next one; when all are busy the error has
 * code OSM_BUSY (the run is retried later). Any other failure is final for the day.
 */
export async function searchOsm(
  query: string,
  city: string,
  options?: { timeoutMs?: number }
): Promise<{ areaFound: boolean; places: OsmPlace[] }> {
  const data = buildOverpassQuery(query, city);
  const timeoutMs = options?.timeoutMs ?? 55_000;
  let last: HttpError | null = null;
  for (const url of overpassEndpoints()) {
    try {
      return await queryServer(url, data, query, timeoutMs);
    } catch (err) {
      if (!(err instanceof HttpError) || err.code !== OSM_BUSY) throw err;
      last = err;
    }
  }
  throw last ?? new HttpError(502, "OpenStreetMap could not be reached; it will be retried", OSM_BUSY);
}
