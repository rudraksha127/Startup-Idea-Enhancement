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
import { cityFromAddress, scoreDiscoveredLead, type Tier } from "./scoring.js";
import { DISCOVERY_SOURCE, istDate, istDayStart, istHour } from "./time.js";

export { DISCOVERY_SOURCE, istDate, istDayStart, istHour };

/**
 * Daily lead discovery (decision D-discovery, 4 Dec 2026).
 *
 * Each day the organization's saved searches are run through the official Places API (New),
 * at most `discovery_daily_searches` of them and each at most once (the daily slot). New
 * operating businesses become Prospect leads with only place ID, name, type and city stored
 * (D-places-storage). The website, rating and review count Google returns are used in memory to
 * audit and score the lead; what is stored is our own audit and score. Nobody is contacted.
 */
/** Overridable in tests: the audit's page fetcher and the clock. */
export const discoveryDeps: { fetchPage?: AuditFetchDeps["fetchPage"]; now: () => Date } = { now: () => new Date() };

export const searchInputSchema = z
  .object({
    query: z.string().trim().min(2, "Say what kind of business to look for").max(120),
    city: z.string().trim().min(2, "Say which city or area").max(120),
  })
  .strip();
const searchPatchSchema = z
  .object({ active: z.boolean().optional(), query: z.string().trim().min(2).max(120).optional(), city: z.string().trim().min(2).max(120).optional() })
  .strip();
const settingsSchema = z.object({ dailySearches: z.number().int().min(1).max(20) }).strip();

export interface DiscoveredLead {
  leadId: string;
  name: string;
  city: string;
  score: number;
  tier: Tier;
  hasWebsite: boolean;
}

export interface SearchRunResult {
  run: DiscoveryRunRecord | null;
  /** Set when the search had already used today's slot. */
  alreadyRan?: boolean;
  leads: DiscoveredLead[];
}

const ZERO: RunCounts = { found: 0, newLeads: 0, duplicates: 0, audited: 0, noWebsite: 0, errors: 0 };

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
      return await DiscoveryRepository.createSearch({ organizationId: orgId, query: input.query, city: input.city, createdBy: userId });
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
      } catch (err) {
        if (isDuplicate(err)) counts.duplicates++;
        else counts.errors++;
      }
    }

    await DiscoveryRepository.markSearched(search.searchId, nextPageToken);
    const finished = await DiscoveryRepository.finishRun(run.runId, "completed", counts);
    await AuditLogsRepository.log({
      auditId: "",
      organizationId: orgId,
      userId,
      action: "discovery.run",
      resource: `discovery_run:${run.runId}`,
      metadataJson: JSON.stringify({ searchId: search.searchId, trigger, ...counts }),
    });
    return { run: finished, leads: leads.map(({ audited: _a, ...l }) => l) };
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

    const hasWebsite = Boolean(place.website);
    let auditScore: number | null = null;
    let unreachable = false;
    if (place.website) {
      try {
        const result = await runBackendWebsiteAudit({ website: place.website }, { fetchPage: discoveryDeps.fetchPage });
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

    const scored = scoreDiscoveredLead({ hasWebsite, auditScore, websiteUnreachable: unreachable, rating: place.rating, reviewCount: place.reviewCount });
    await LeadsRepository.update(created.leadId, orgId, { opportunityScore: scored.score });
    await LeadsRepository.addNote({
      noteId: newId("note"),
      leadId: created.leadId,
      organizationId: orgId,
      author: "Daily discovery",
      text: `Found by the daily search "${search.query}" in ${search.city} on ${runDate}. Score ${scored.score}/100 (${scored.tier}). ${scored.reasons.join(". ")}.`,
    });
    return { leadId: created.leadId, name: created.businessName, city, score: scored.score, tier: scored.tier, hasWebsite, audited: auditScore !== null };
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
    const { leads } = await LeadsRepository.findByOrg(orgId, { source: DISCOVERY_SOURCE, createdFrom: firstStart, limit: 5 });
    const completed = runs.filter((r) => r.status === "completed");
    const newLeads = completed.reduce((n, r) => n + r.newLeads, 0);
    const lines = [`AgencyOS daily discovery, ${runDate}`];
    lines.push(`${newLeads} new lead${newLeads === 1 ? "" : "s"} from ${completed.length} search${completed.length === 1 ? "" : "es"}.`);
    const noSite = completed.reduce((n, r) => n + r.noWebsite, 0);
    if (newLeads > 0) lines.push(`${noSite} of them have no website listed on Google.`);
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
