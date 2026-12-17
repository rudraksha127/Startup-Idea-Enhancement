import { getDb } from "../infrastructure/persistence/sql/database.js";
import type { SqlExecutor } from "../infrastructure/persistence/sql/executor.js";
import { fromRow, newId } from "../infrastructure/persistence/sql/rows.js";

export type DiscoverySource = "osm" | "google";

export interface DiscoverySearchRecord {
  searchId: string;
  organizationId: string;
  query: string;
  city: string;
  /** Where the search runs: OpenStreetMap (free) or Google Places (billed). */
  source: DiscoverySource;
  active: boolean;
  nextPageToken?: string;
  lastRunAt?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DiscoveryRunRecord {
  runId: string;
  organizationId: string;
  searchId?: string;
  query: string;
  city: string;
  runDate: string;
  trigger: "schedule" | "manual";
  status: "running" | "completed" | "failed" | "skipped";
  found: number;
  newLeads: number;
  duplicates: number;
  audited: number;
  noWebsite: number;
  /** New leads with at least one stored contact. */
  withContacts: number;
  errors: number;
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

/** `date` columns come back as Date (pg) or string (PGlite); always expose YYYY-MM-DD. */
function mapRun(row: Record<string, unknown>): DiscoveryRunRecord {
  const r = fromRow<DiscoveryRunRecord & { runDate: unknown }>(row);
  const d = row.run_date;
  const runDate = d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10);
  return { ...r, runDate };
}
const mapSearch = (row: Record<string, unknown>) => fromRow<DiscoverySearchRecord>(row);

export type RunCounts = Pick<DiscoveryRunRecord, "found" | "newLeads" | "duplicates" | "audited" | "noWebsite" | "withContacts" | "errors">;

export class DiscoveryRepository {
  // ------------------------------------------------------------ searches
  static async listSearches(orgId: string, q?: SqlExecutor): Promise<DiscoverySearchRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.discovery_searches where organization_id = $1 order by created_at", [orgId]);
    return rows.map(mapSearch);
  }

  static async findSearch(searchId: string, orgId: string, q?: SqlExecutor): Promise<DiscoverySearchRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("select * from public.discovery_searches where search_id = $1 and organization_id = $2", [searchId, orgId]);
    return rows[0] ? mapSearch(rows[0]) : null;
  }

  static async createSearch(data: { organizationId: string; query: string; city: string; source: DiscoverySource; createdBy?: string }, q?: SqlExecutor) {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      `insert into public.discovery_searches (search_id, organization_id, query, city, source, created_by)
       values ($1, $2, $3, $4, $5, $6) returning *`,
      [newId("dsr"), data.organizationId, data.query, data.city, data.source, data.createdBy ?? null]
    );
    return mapSearch(rows[0]);
  }

  static async updateSearch(searchId: string, orgId: string, fields: { active?: boolean; query?: string; city?: string; source?: DiscoverySource }, q?: SqlExecutor) {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      `update public.discovery_searches
          set active = coalesce($3, active), query = coalesce($4, query), city = coalesce($5, city), source = coalesce($6, source),
              next_page_token = case when $4::text is not null or $5::text is not null or $6::text is not null then null else next_page_token end
        where search_id = $1 and organization_id = $2 returning *`,
      [searchId, orgId, fields.active ?? null, fields.query ?? null, fields.city ?? null, fields.source ?? null]
    );
    return rows[0] ? mapSearch(rows[0]) : null;
  }

  static async deleteSearch(searchId: string, orgId: string, q?: SqlExecutor): Promise<boolean> {
    const db = q ?? (await getDb());
    const { rows } = await db.query("delete from public.discovery_searches where search_id = $1 and organization_id = $2 returning search_id", [searchId, orgId]);
    return rows.length > 0;
  }

  static async markSearched(searchId: string, nextPageToken: string | null, q?: SqlExecutor): Promise<void> {
    const db = q ?? (await getDb());
    await db.query("update public.discovery_searches set next_page_token = $2, last_run_at = now() where search_id = $1", [searchId, nextPageToken]);
  }

  /** Which of these OpenStreetMap elements are already leads in the organization. */
  static async knownOsmIds(orgId: string, osmIds: string[], q?: SqlExecutor): Promise<Set<string>> {
    const map = await this.knownOsmLeadMap(orgId, osmIds, q);
    return new Set(map.keys());
  }

  /** Map of OpenStreetMap element id -> leadId for existing org leads. */
  static async knownOsmLeadMap(orgId: string, osmIds: string[], q?: SqlExecutor): Promise<Map<string, string>> {
    if (osmIds.length === 0) return new Map();
    const db = q ?? (await getDb());
    const { rows } = await db.query<{ osm_id: string; lead_id: string }>(
      "select osm_id, lead_id from public.leads where organization_id = $1 and osm_id = any($2::text[])",
      [orgId, osmIds]
    );
    return new Map(rows.map((r) => [r.osm_id, r.lead_id]));
  }

  /**
   * Active searches that have not used their slot today (a skipped slot may be retried),
   * least recently run first.
   */
  static async dueSearches(orgId: string, runDate: string, limit: number, q?: SqlExecutor): Promise<DiscoverySearchRecord[]> {
    const db = q ?? (await getDb());
    const safe = Math.min(Math.max(Math.floor(limit), 0), 50);
    if (safe === 0) return [];
    const { rows } = await db.query(
      `select s.* from public.discovery_searches s
        where s.organization_id = $1 and s.active
          and not exists (select 1 from public.discovery_runs r
                           where r.search_id = s.search_id and r.run_date = $2::date and r.status <> 'skipped')
        order by s.last_run_at asc nulls first, s.created_at asc
        limit ${safe}`,
      [orgId, runDate]
    );
    return rows.map(mapSearch);
  }

  /** Organizations that have at least one active search (the scheduler's work list). */
  static async orgsWithActiveSearches(q?: SqlExecutor): Promise<Array<{ orgId: string; dailySearches: number }>> {
    const db = q ?? (await getDb());
    const { rows } = await db.query<{ org_id: string; discovery_daily_searches: number }>(
      `select o.org_id, o.discovery_daily_searches from public.organizations o
        where exists (select 1 from public.discovery_searches s where s.organization_id = o.org_id and s.active)
        order by o.org_id`
    );
    return rows.map((r) => ({ orgId: r.org_id, dailySearches: r.discovery_daily_searches }));
  }

  static async getDailySearches(orgId: string, q?: SqlExecutor): Promise<number> {
    const db = q ?? (await getDb());
    const { rows } = await db.query<{ n: number }>("select discovery_daily_searches as n from public.organizations where org_id = $1", [orgId]);
    return rows[0]?.n ?? 3;
  }

  static async setDailySearches(orgId: string, n: number, q?: SqlExecutor): Promise<void> {
    const db = q ?? (await getDb());
    await db.query("update public.organizations set discovery_daily_searches = $2 where org_id = $1", [orgId, n]);
  }

  // ------------------------------------------------------------ runs
  /** Non-skipped runs today: these count against the daily number of searches. */
  static async usedSlots(orgId: string, runDate: string, q?: SqlExecutor): Promise<number> {
    const db = q ?? (await getDb());
    const { rows } = await db.query<{ n: number }>(
      "select count(*)::int as n from public.discovery_runs where organization_id = $1 and run_date = $2::date and status <> 'skipped'",
      [orgId, runDate]
    );
    return rows[0].n;
  }

  /**
   * Claims today's slot for a search. Returns the run, or null when the search already ran (or is
   * running) today. A slot that was skipped (no key, no credits) can be claimed again.
   */
  static async claimSlot(
    search: DiscoverySearchRecord,
    runDate: string,
    trigger: "schedule" | "manual",
    q?: SqlExecutor
  ): Promise<DiscoveryRunRecord | null> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      `insert into public.discovery_runs (run_id, organization_id, search_id, query, city, run_date, trigger, status)
       values ($1, $2, $3, $4, $5, $6::date, $7, 'running')
       on conflict (search_id, run_date) do update
          set status = 'running', trigger = excluded.trigger, error = null, started_at = now(), finished_at = null,
              found = 0, new_leads = 0, duplicates = 0, audited = 0, no_website = 0, with_contacts = 0, errors = 0
        where public.discovery_runs.status = 'skipped'
       returning *`,
      [newId("drun"), search.organizationId, search.searchId, search.query, search.city, runDate, trigger]
    );
    return rows[0] ? mapRun(rows[0]) : null;
  }

  static async finishRun(
    runId: string,
    status: "completed" | "failed" | "skipped",
    counts: RunCounts,
    error?: string,
    q?: SqlExecutor
  ): Promise<DiscoveryRunRecord> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      `update public.discovery_runs
          set status = $2, found = $3, new_leads = $4, duplicates = $5, audited = $6, errors = $7, error = $8, no_website = $9, with_contacts = $10, finished_at = now()
        where run_id = $1 returning *`,
      [runId, status, counts.found, counts.newLeads, counts.duplicates, counts.audited, counts.errors, error ?? null, counts.noWebsite, counts.withContacts]
    );
    return mapRun(rows[0]);
  }

  static async listRuns(orgId: string, limit = 30, q?: SqlExecutor): Promise<DiscoveryRunRecord[]> {
    const db = q ?? (await getDb());
    const safe = Math.min(Math.max(Math.floor(limit), 1), 200);
    const { rows } = await db.query(
      `select * from public.discovery_runs where organization_id = $1 order by started_at desc limit ${safe}`,
      [orgId]
    );
    return rows.map(mapRun);
  }

  static async runsOn(orgId: string, runDate: string, q?: SqlExecutor): Promise<DiscoveryRunRecord[]> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select * from public.discovery_runs where organization_id = $1 and run_date = $2::date order by started_at",
      [orgId, runDate]
    );
    return rows.map(mapRun);
  }

  // ------------------------------------------------------------ daily summary
  static async summarySent(orgId: string, runDate: string, q?: SqlExecutor): Promise<boolean> {
    const db = q ?? (await getDb());
    const { rows } = await db.query(
      "select 1 from public.discovery_days where organization_id = $1 and run_date = $2::date and summary_sent_at is not null",
      [orgId, runDate]
    );
    return rows.length > 0;
  }

  /** True for exactly one caller per organization per day. */
  static async claimSummary(orgId: string, runDate: string, q?: SqlExecutor): Promise<boolean> {
    const db = q ?? (await getDb());
    await db.query(
      "insert into public.discovery_days (organization_id, run_date) values ($1, $2::date) on conflict do nothing",
      [orgId, runDate]
    );
    const { rows } = await db.query(
      `update public.discovery_days set summary_sent_at = now()
        where organization_id = $1 and run_date = $2::date and summary_sent_at is null returning organization_id`,
      [orgId, runDate]
    );
    return rows.length > 0;
  }
}
