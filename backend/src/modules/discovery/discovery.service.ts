import { z } from "zod";
import { HttpError } from "../../common/http-error.js";
import { newId } from "../../infrastructure/persistence/sql/rows.js";
import { DiscoveryRepository, type DiscoveryRunRecord, type DiscoverySearchRecord, type RunCounts } from "../../repositories/discovery.repository.js";
import { LeadsRepository } from "../../repositories/leads.repository.js";
import { OrganizationsRepository } from "../../repositories/organizations.repository.js";
import { AuditLogsRepository } from "../../repositories/audit-logs.repository.js";
import { MapsService, type PlaceResult } from "../maps/maps.service.js";
import { LeadsService } from "../leads/leads.service.js";
import { runBackendWebsiteAudit, type AuditFetchDeps } from "../leads/website-audit-engine.js";
import { sendTelegram, type TelegramResult } from "../../integrations/telegram.js";
import { OSM_ATTRIBUTION, OSM_BUSY, areaName, searchOsm, type OsmPlace } from "../../integrations/overpass.js";
import { cityFromAddress, scoreDiscoveredLead, type Tier } from "./scoring.js";
import { ContactsService } from "../contacts/contacts.service.js";
import { DISCOVERY_SOURCE, DISCOVERY_SOURCES, OSM_DISCOVERY_SOURCE, istDate, istDayStart, istHour } from "./time.js";

export { DISCOVERY_SOURCE, OSM_DISCOVERY_SOURCE, istDate, istDayStart, istHour };

/** New leads added per OpenStreetMap search per day (Google returns 20 per page). */
export const OSM_PER_RUN = 20;

/**
 * Daily lead discovery (decision D-discovery, 4 Dec 2026).
 *
 * Each day the organization's saved searches are run, at most `discovery_daily_searches` of them
 * and each at most once (the daily slot). Each search names its source:
 *  - "osm": OpenStreetMap through the public Overpass API (free). Open data (ODbL), so name, type,
 *    address, website, phone and email are stored with attribution. Up to OSM_PER_RUN new leads.
 *  - "google": the official Places API (New), billed. Only place ID, name, type and city are stored
 *    (D-places-storage); website, rating and reviews are used in memory to audit and score.
 * Our own website audit and score are stored. Nobody is contacted.
 */
/** Overridable in tests: the audit's page fetcher and the clock. */
export const discoveryDeps: { fetchPage?: AuditFetchDeps["fetchPage"]; now: () => Date } = { now: () => new Date() };

export const searchInputSchema = z
  .object({
    query: z.string().trim().min(2, "Say what kind of business to look for").max(120),
    city: z.string().trim().min(2, "Say which city or area").max(120),
    source: z.enum(["osm", "google"]).default("osm"),
  })
  .strip();
const searchPatchSchema = z
  .object({
    active: z.boolean().optional(),
    query: z.string().trim().min(2).max(120).optional(),
    city: z.string().trim().min(2).max(120).optional(),
    source: z.enum(["osm", "google"]).optional(),
  })
  .strip();
const settingsSchema = z.object({ dailySearches: z.number().int().min(1).max(20) }).strip();

export interface DiscoveredLead {
  leadId: string;
  name: string;
  city: string;
  score: number;
  tier: Tier;
  hasWebsite: boolean;
  /** At least one published email or phone is stored for the lead. */
  hasContact: boolean;
}

export interface SearchRunResult {
  run: DiscoveryRunRecord | null;
  /** Set when the search had already used today's slot. */
  alreadyRan?: boolean;
  leads: DiscoveredLead[];
}

const ZERO: RunCounts = { found: 0, newLeads: 0, duplicates: 0, audited: 0, noWebsite: 0, withContacts: 0, errors: 0 };

function isDuplicate(err: unknown) {
  return err instanceof HttpError && err.code === "DUPLICATE_LEAD";
}

export class DiscoveryService {
  // ------------------------------------------------------------ saved searches
  static async listSearches(orgId: string) {
    const [searches, dailySearches] = await Promise.all([DiscoveryRepository.listSearches(orgId), DiscoveryRepository.getDailySearches(orgId)]);
    return { searches, dailySearches, placesConfigured: MapsService.getStatus().configured };
  }

  static async addSearch(orgId: string, body: unknown, userId?: string) {
    const input = searchInputSchema.parse(body ?? {});
    try {
      return await DiscoveryRepository.createSearch({ organizationId: orgId, query: input.query, city: input.city, source: input.source, createdBy: userId });
    } catch (err) {
      if ((err as { code?: string })?.code === "23505") throw new HttpError(409, "You already have this search", "DUPLICATE_SEARCH");
      throw err;
    }
  }

  static async updateSearch(orgId: string, searchId: string, body: unknown) {
    const input = searchPatchSchema.parse(body ?? {});
    try {
      const updated = await DiscoveryRepository.updateSearch(searchId, orgId, input);
      if (!updated) throw new HttpError(404, "Search not found", "NOT_FOUND");
      return updated;
    } catch (err) {
      if ((err as { code?: string })?.code === "23505") throw new HttpError(409, "You already have this search", "DUPLICATE_SEARCH");
      throw err;
    }
  }

  static async deleteSearch(orgId: string, searchId: string) {
    if (!(await DiscoveryRepository.deleteSearch(searchId, orgId))) throw new HttpError(404, "Search not found", "NOT_FOUND");
  }

  static async updateSettings(orgId: string, body: unknown) {
    const { dailySearches } = settingsSchema.parse(body ?? {});
    await DiscoveryRepository.setDailySearches(orgId, dailySearches);
    return { dailySearches };
  }

  static listRuns(orgId: string) {
    return DiscoveryRepository.listRuns(orgId, 50);
  }

  // ------------------------------------------------------------ one search
  /** Runs one saved search in today's slot. Never contacts anyone. */
  static async runSearch(search: DiscoverySearchRecord, runDate: string, trigger: "schedule" | "manual", userId?: string): Promise<SearchRunResult> {
    const run = await DiscoveryRepository.claimSlot(search, runDate, trigger);
    if (!run) return { run: null, alreadyRan: true, leads: [] };
    const orgId = search.organizationId;
    if (search.source === "osm") return this.runOsmSearch(search, run, runDate, trigger, userId);

    if (!MapsService.getStatus().configured) {
      return { run: await DiscoveryRepository.finishRun(run.runId, "skipped", ZERO, "No Google Places API key (GOOGLE_MAPS_SERVER_KEY)"), leads: [] };
    }
    if ((await OrganizationsRepository.reserveCredits(orgId, 1)) === null) {
      return { run: await DiscoveryRepository.finishRun(run.runId, "skipped", ZERO, "No credits left"), leads: [] };
    }

    let places: PlaceResult[];
    let nextPageToken: string | null;
    try {
      ({ places, nextPageToken } = await this.searchWithRetry(orgId, search));
    } catch (err) {
      await OrganizationsRepository.refundCredits(orgId, 1);
      const message = err instanceof HttpError ? err.message : "Google Places search failed";
      return { run: await DiscoveryRepository.finishRun(run.runId, "failed", ZERO, message), leads: [] };
    }

    const counts: RunCounts = { ...ZERO, found: places.length };
    const leads: Array<DiscoveredLead & { audited: boolean }> = [];
    for (const place of places) {
      if (place.businessStatus && place.businessStatus !== "OPERATIONAL") continue;
      if (place.alreadyLead) {
        counts.duplicates++;
        continue;
      }
      if (!place.name.trim()) continue;
      try {
        const lead = await this.addPlace(orgId, search, place, runDate);
        leads.push(lead);
        counts.newLeads++;
        if (lead.audited) counts.audited++;
        if (!lead.hasWebsite) counts.noWebsite++;
        if (lead.hasContact) counts.withContacts++;
      } catch (err) {
        if (isDuplicate(err)) counts.duplicates++;
        else counts.errors++;
      }
    }

    await DiscoveryRepository.markSearched(search.searchId, nextPageToken);
    return this.complete(search, run, counts, leads, trigger, userId);
  }

  private static async complete(
    search: DiscoverySearchRecord,
    run: DiscoveryRunRecord,
    counts: RunCounts,
    leads: Array<DiscoveredLead & { audited: boolean }>,
    trigger: "schedule" | "manual",
    userId?: string
  ): Promise<SearchRunResult> {
    const finished = await DiscoveryRepository.finishRun(run.runId, "completed", counts);
    await AuditLogsRepository.log({
      auditId: "",
      organizationId: search.organizationId,
      userId,
      action: "discovery.run",
      resource: `discovery_run:${run.runId}`,
      metadataJson: JSON.stringify({ searchId: search.searchId, source: search.source, trigger, ...counts }),
    });
    return { run: finished, leads: leads.map(({ audited: _a, ...l }) => l) };
  }

  /**
   * OpenStreetMap search: free, so no credit is used. Places that are already leads are skipped
   * before anything is written; the first OSM_PER_RUN new ones (stable order) become leads, so the
   * next day continues where this one stopped. A busy or unreachable Overpass server leaves the
   * slot "skipped", so a later tick retries it.
   */
  private static async runOsmSearch(
    search: DiscoverySearchRecord,
    run: DiscoveryRunRecord,
    runDate: string,
    trigger: "schedule" | "manual",
    userId?: string
  ): Promise<SearchRunResult> {
    const orgId = search.organizationId;
    let result: Awaited<ReturnType<typeof searchOsm>>;
    try {
      result = await searchOsm(search.query, search.city);
    } catch (err) {
      const message = err instanceof HttpError ? err.message : "OpenStreetMap search failed";
      const status = err instanceof HttpError && err.code === OSM_BUSY ? "skipped" : "failed";
      return { run: await DiscoveryRepository.finishRun(run.runId, status, ZERO, message), leads: [] };
    }
    if (!result.areaFound) {
      const message = `"${search.city}" was not found on OpenStreetMap; try the city name only, e.g. "Indore"`;
      return { run: await DiscoveryRepository.finishRun(run.runId, "failed", ZERO, message), leads: [] };
    }

    const known = await DiscoveryRepository.knownOsmIds(orgId, result.places.map((p) => p.osmId));
    const counts: RunCounts = { ...ZERO, found: result.places.length, duplicates: known.size };
    const leads: Array<DiscoveredLead & { audited: boolean }> = [];
    for (const place of result.places) {
      if (counts.newLeads >= OSM_PER_RUN) break;
      if (known.has(place.osmId)) continue;
      try {
        const lead = await this.addOsmPlace(orgId, search, place, runDate);
        leads.push(lead);
        counts.newLeads++;
        if (lead.audited) counts.audited++;
        if (!lead.hasWebsite) counts.noWebsite++;
        if (lead.hasContact) counts.withContacts++;
      } catch (err) {
        if (isDuplicate(err)) counts.duplicates++;
        else counts.errors++;
      }
    }
    await DiscoveryRepository.markSearched(search.searchId, null);
    return this.complete(search, run, counts, leads, trigger, userId);
  }

  /** Creates a lead from open data (stored with attribution), then audits and scores it. */
  private static async addOsmPlace(orgId: string, search: DiscoverySearchRecord, place: OsmPlace, runDate: string) {
    const city = place.city ?? areaName(search.city);
    // Opted-out contacts are dropped before anything is stored.
    const allowed = await ContactsService.allowedOsmContacts(orgId, place.email, place.phone);
    const created = await LeadsService.createLead(
      {
        businessName: place.name,
        category: place.typeLabel,
        city: city.slice(0, 100),
        address: place.address,
        website: place.website,
        phone: allowed.phone,
        email: allowed.email,
        osmId: place.osmId,
        source: OSM_DISCOVERY_SOURCE,
        sourceAttribution: `Daily search: ${search.query} in ${search.city}. Data ${OSM_ATTRIBUTION}, https://www.openstreetmap.org/${place.osmId}`.slice(0, 500),
      } as Parameters<typeof LeadsService.createLead>[0],
      orgId
    );
    await ContactsService.addOsmContacts(orgId, created.leadId, place.osmId, allowed.contacts);
    return this.auditAndScore(orgId, search, runDate, created, { website: place.website, rating: null, reviewCount: null, listedOn: "OpenStreetMap", city });
  }

  /** A stored page token can expire; then the search starts again from the first page. */
  private static async searchWithRetry(orgId: string, search: DiscoverySearchRecord) {
    const body = { query: search.query, city: search.city };
    if (!search.nextPageToken) return MapsService.searchPlaces(orgId, body);
    try {
      return await MapsService.searchPlaces(orgId, { ...body, pageToken: search.nextPageToken });
    } catch {
      return MapsService.searchPlaces(orgId, body);
    }
  }

  /** Creates the lead (minimal fields), audits its website in memory, stores our audit and score. */
  private static async addPlace(orgId: string, search: DiscoverySearchRecord, place: PlaceResult, runDate: string): Promise<DiscoveredLead & { audited: boolean }> {
    const city = cityFromAddress(place.address, search.city);
    const created = await LeadsService.createLead(
      {
        businessName: place.name.slice(0, 200),
        category: place.typeLabel?.slice(0, 100) ?? undefined,
        city: city.slice(0, 100),
        googlePlaceId: place.placeId,
        source: DISCOVERY_SOURCE,
        sourceAttribution: `Daily search: ${search.query} in ${search.city}`.slice(0, 500),
      } as Parameters<typeof LeadsService.createLead>[0],
      orgId
    );

    return this.auditAndScore(orgId, search, runDate, created, {
      website: place.website ?? undefined,
      rating: place.rating ?? null,
      reviewCount: place.reviewCount ?? null,
      listedOn: "Google",
      city,
    });
  }

  /** Audits the website (if any), stores our audit, score and a note. */
  private static async auditAndScore(
    orgId: string,
    search: DiscoverySearchRecord,
    runDate: string,
    created: { leadId: string; businessName: string },
    info: { website?: string; rating: number | null; reviewCount: number | null; listedOn: "Google" | "OpenStreetMap"; city: string }
  ): Promise<DiscoveredLead & { audited: boolean }> {
    const hasWebsite = Boolean(info.website);
    let auditScore: number | null = null;
    let unreachable = false;
    if (info.website) {
      try {
        const result = await runBackendWebsiteAudit({ website: info.website }, { fetchPage: discoveryDeps.fetchPage });
        if (result.dataMode === "live_html") {
          await LeadsRepository.saveAudit({
            auditId: newId("audit"),
            leadId: created.leadId,
            organizationId: orgId,
            performanceScore: result.performanceScore,
            seoScore: result.seoScore,
            accessibilityScore: result.accessibilityScore,
            mobileScore: result.mobileScore,
            detectedTech: result.detectedTech,
            issuesJson: JSON.stringify(result.issues),
          });
          auditScore = result.overallScore;
        } else {
          unreachable = true;
        }
      } catch {
        unreachable = true; // blocked or malformed URL: nothing measured, nothing stored
      }
    }

    // Contacts the business publishes on its own site (D-contacts), only when the site answered.
    let hasContact = false;
    if (info.website && auditScore !== null) {
      try {
        const found = await ContactsService.enrichLead(created.leadId, orgId, { website: info.website, fetchPage: discoveryDeps.fetchPage });
        hasContact = found.contacts.length > 0;
      } catch {
        hasContact = false; // the lead and its audit stay; contacts can be looked up again later
      }
    }
    if (!hasContact) hasContact = await ContactsService.hasContact(created.leadId, orgId);

    const scored = scoreDiscoveredLead({
      hasWebsite,
      auditScore,
      websiteUnreachable: unreachable,
      rating: info.rating,
      reviewCount: info.reviewCount,
      listedOn: info.listedOn,
    });
    await LeadsRepository.update(created.leadId, orgId, { opportunityScore: scored.score });
    await LeadsRepository.addNote({
      noteId: newId("note"),
      leadId: created.leadId,
      organizationId: orgId,
      author: "Daily discovery",
      text: `Found by the daily ${info.listedOn} search "${search.query}" in ${search.city} on ${runDate}. Score ${scored.score}/100 (${scored.tier}). ${scored.reasons.join(". ")}.`,
    });
    return { leadId: created.leadId, name: created.businessName, city: info.city, score: scored.score, tier: scored.tier, hasWebsite, hasContact, audited: auditScore !== null };
  }

  // ------------------------------------------------------------ one organization, one day
  /** Runs the organization's due searches for today, up to its daily number. */
  static async runOrg(orgId: string, trigger: "schedule" | "manual", userId?: string) {
    const runDate = istDate(discoveryDeps.now());
    const daily = await DiscoveryRepository.getDailySearches(orgId);
    const remaining = daily - (await DiscoveryRepository.usedSlots(orgId, runDate));
    const due = await DiscoveryRepository.dueSearches(orgId, runDate, remaining);
    const results: SearchRunResult[] = [];
    for (const search of due) results.push(await this.runSearch(search, runDate, trigger, userId));
    return {
      runDate,
      dailySearches: daily,
      runs: results.flatMap((r) => (r.run ? [r.run] : [])),
      leads: results.flatMap((r) => r.leads),
    };
  }

  /** The founder's daily summary, built from today's stored runs and leads. */
  static async buildSummary(orgId: string, runDate: string): Promise<string> {
    const runs = await DiscoveryRepository.runsOn(orgId, runDate);
    // Leads created by today's runs: from the first run's start (the database clock), top 5 by score.
    const firstStart = runs.length ? new Date(Math.min(...runs.map((r) => Date.parse(r.startedAt)))) : istDayStart(runDate);
    const { leads } = await LeadsRepository.findByOrg(orgId, { source: DISCOVERY_SOURCES, createdFrom: firstStart, limit: 5 });
    const completed = runs.filter((r) => r.status === "completed");
    const newLeads = completed.reduce((n, r) => n + r.newLeads, 0);
    const lines = [`AgencyOS daily discovery, ${runDate}`];
    lines.push(`${newLeads} new lead${newLeads === 1 ? "" : "s"} from ${completed.length} search${completed.length === 1 ? "" : "es"}.`);
    const noSite = completed.reduce((n, r) => n + r.noWebsite, 0);
    if (newLeads > 0) {
      lines.push(`${noSite} of them have no website listed.`);
      const contactable = completed.reduce((n, r) => n + (r.withContacts ?? 0), 0);
      lines.push(`${contactable} have a published email or phone number.`);
    }
    const top = leads.filter((l) => typeof l.opportunityScore === "number");
    if (top.length) {
      lines.push("", "Top by score:");
      for (const l of top) lines.push(`• ${l.businessName}${l.city ? `, ${l.city}` : ""}: ${Math.round(Number(l.opportunityScore))}/100`);
    }
    const empty = completed.filter((r) => r.found > 0 && r.newLeads === 0);
    if (empty.length) lines.push("", `No new businesses from: ${empty.map((r) => `${r.query} in ${r.city}`).join("; ")}. Consider adding new areas.`);
    const problems = runs.filter((r) => r.status === "skipped" || r.status === "failed");
    if (problems.length) {
      lines.push("", "Problems:");
      for (const r of problems) lines.push(`• ${r.query} in ${r.city}: ${r.status}${r.error ? ` (${r.error})` : ""}`);
    }
    if (runs.length === 0) lines.push("No searches ran today.");
    const app = process.env.APP_URL?.trim();
    if (app && /^https?:\/\//.test(app)) lines.push("", `Open: ${app.replace(/\/$/, "")}/leads?new=today`);
    return lines.join("\n");
  }

  // ------------------------------------------------------------ scheduler tick
  /**
   * One scheduler tick: from DISCOVERY_HOUR (IST) on, each organization with active searches gets
   * its due searches run and, once nothing is still running, one Telegram summary for the day.
   * Safe to call any number of times and from several processes (slot and summary claims).
   */
  static async tick(): Promise<{ orgs: number; summaries: number }> {
    const now = discoveryDeps.now();
    const hour = Number(process.env.DISCOVERY_HOUR ?? 7);
    if (istHour(now) < (Number.isFinite(hour) ? hour : 7)) return { orgs: 0, summaries: 0 };
    const runDate = istDate(now);
    let summaries = 0;
    const orgs = await DiscoveryRepository.orgsWithActiveSearches();
    for (const { orgId } of orgs) {
      if (await DiscoveryRepository.summarySent(orgId, runDate)) continue;
      try {
        await this.runOrg(orgId, "schedule");
      } catch (err) {
        console.error(`[Discovery] run failed for an organization: ${(err as Error)?.message ?? "error"}`);
      }
      const runs = await DiscoveryRepository.runsOn(orgId, runDate);
      if (runs.some((r) => r.status === "running")) continue; // another process is mid-run; it sends the summary
      if (!(await DiscoveryRepository.claimSummary(orgId, runDate))) continue;
      const result: TelegramResult = await sendTelegram(await this.buildSummary(orgId, runDate));
      if (result.sent) summaries++;
    }
    return { orgs: orgs.length, summaries };
  }
}
