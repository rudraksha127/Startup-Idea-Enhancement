import { getDb } from "../../infrastructure/persistence/sql/database.js";
import { AgentOrchestrator } from "../agents/agent-orchestrator.js";

const ACTIVE_STAGES = ["Qualified", "Interested", "Meeting", "Requirements", "Proposal", "Negotiation"];
const MEETING_PLUS = ["Meeting", "Requirements", "Proposal", "Negotiation"];
const MONTHS = 6;

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Month buckets (YYYY-MM, oldest first) covering the last `MONTHS` months including this one. */
function monthKeys(now = new Date()): string[] {
  const keys: string[] = [];
  for (let i = MONTHS - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  return keys;
}

const monthLabel = (key: string) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });

/** Percentage change, or null when there is no previous period to compare with. */
function trend(current: number, previous: number): string | null {
  if (previous <= 0) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  return `${pct >= 0 ? "+" : ""}${pct}%`;
}

/**
 * Dashboard numbers, all computed from stored rows. Nothing is padded, projected or invented:
 * a fresh workspace returns zeros and empty series.
 */
export class DashboardService {
  static async getMetrics(orgId: string) {
    const db = await getDb();
    const keys = monthKeys();
    const since = `${keys[0]}-01`;

    const [stageRows, leadMonths, eventMonths, sourceRows, clientRow, invoiceMonths, invoiceTotals, runRows] = await Promise.all([
      db.query<{ stage: string; n: number }>(
        "select stage, count(*)::int as n from public.leads where organization_id = $1 group by stage",
        [orgId]
      ),
      db.query<{ m: string; n: number }>(
        `select to_char(created_at at time zone 'UTC', 'YYYY-MM') as m, count(*)::int as n
         from public.leads where organization_id = $1 and created_at >= $2::date group by 1`,
        [orgId, since]
      ),
      db.query<{ m: string; to_stage: string; n: number }>(
        `select to_char(created_at at time zone 'UTC', 'YYYY-MM') as m, to_stage, count(*)::int as n
         from public.lead_stage_events
         where organization_id = $1 and created_at >= $2::date and to_stage in ('Qualified','Meeting','Won')
         group by 1, 2`,
        [orgId, since]
      ),
      db.query<{ source: string; n: number }>(
        "select source, count(*)::int as n from public.leads where organization_id = $1 group by source order by n desc",
        [orgId]
      ),
      db.query<{ active: number; total: number }>(
        `select count(*) filter (where status in ('Active','Onboarding'))::int as active, count(*)::int as total
         from public.clients where organization_id = $1`,
        [orgId]
      ),
      db.query<{ m: string; amount: number }>(
        `select to_char(coalesce(paid_at, created_at) at time zone 'UTC', 'YYYY-MM') as m, sum(amount) as amount
         from public.invoices where organization_id = $1 and status = 'Paid' and coalesce(paid_at, created_at) >= $2::date
         group by 1`,
        [orgId, since]
      ),
      db.query<{ paid: number; outstanding: number }>(
        `select coalesce(sum(amount) filter (where status = 'Paid'), 0) as paid,
                coalesce(sum(amount) filter (where status in ('Pending','Overdue')), 0) as outstanding
         from public.invoices where organization_id = $1`,
        [orgId]
      ),
      db.query<{ agent_id: string; runs_today: number; last_status: string; last_run: string }>(
        `select agent_id,
                count(*) filter (where created_at >= date_trunc('day', now()))::int as runs_today,
                (array_agg(status order by created_at desc))[1] as last_status,
                max(created_at) as last_run
         from public.agent_executions where organization_id = $1 group by agent_id`,
        [orgId]
      ),
    ]);

    const byStage = Object.fromEntries(stageRows.rows.map((r) => [r.stage, r.n]));
    const at = (stages: string[]) => stages.reduce((s, k) => s + (byStage[k] ?? 0), 0);
    const totalLeads = stageRows.rows.reduce((s, r) => s + r.n, 0);
    const leadsPerMonth = Object.fromEntries(leadMonths.rows.map((r) => [r.m, r.n]));
    const events = (m: string, stage: string) =>
      eventMonths.rows.find((r) => r.m === m && r.to_stage === stage)?.n ?? 0;
    const paidPerMonth = Object.fromEntries(invoiceMonths.rows.map((r) => [r.m, Number(r.amount)]));
    const cur = keys[keys.length - 1];
    const prev = keys[keys.length - 2];

    const growthHistory = keys.map((m) => ({
      month: monthLabel(m),
      leadsFound: leadsPerMonth[m] ?? 0,
      qualified: events(m, "Qualified"),
      meetings: events(m, "Meeting"),
      won: events(m, "Won"),
    }));
    const hasGrowth = growthHistory.some((g) => g.leadsFound + g.qualified + g.meetings + g.won > 0);

    const paid = Number(invoiceTotals.rows[0]?.paid ?? 0);
    const outstanding = Number(invoiceTotals.rows[0]?.outstanding ?? 0);
    const monthly = keys.map((m) => ({ month: monthLabel(m), amount: paidPerMonth[m] ?? 0 }));

    const definitions = AgentOrchestrator.getRegisteredAgents();
    const agents = runRows.rows.map((r) => {
      const def = definitions.find((d) => d.id === r.agent_id);
      return {
        agentId: r.agent_id,
        name: def?.name ?? r.agent_id,
        role: def?.role ?? "",
        lastStatus: r.last_status,
        lastRunAt: r.last_run,
        runsToday: r.runs_today,
      };
    });

    return {
      metrics: {
        totalLeads,
        activePipeline: at(ACTIVE_STAGES),
        meetingOrLater: at(MEETING_PLUS),
        won: byStage.Won ?? 0,
        activeClients: clientRow.rows[0]?.active ?? 0,
        leadsThisMonth: leadsPerMonth[cur] ?? 0,
        leadsTrend: trend(leadsPerMonth[cur] ?? 0, leadsPerMonth[prev] ?? 0),
      },
      leadsByStage: Object.fromEntries(
        ["Prospect", ...ACTIVE_STAGES, "Won", "Lost"].map((s) => [s, byStage[s] ?? 0])
      ),
      growthHistory: hasGrowth ? growthHistory : [],
      sources: sourceRows.rows.map((r) => ({
        name: r.source,
        count: r.n,
        percentage: totalLeads > 0 ? Math.round((r.n / totalLeads) * 100) : 0,
      })),
      revenueOverview: {
        totalPaid: paid,
        totalFormatted: inr(paid),
        outstanding,
        outstandingFormatted: inr(outstanding),
        trend: trend(paidPerMonth[cur] ?? 0, paidPerMonth[prev] ?? 0),
        monthly: paid > 0 ? monthly : [],
      },
      agents,
    };
  }

  /**
   * The organization's recent real events: leads added, stage moves, website audits, clients added,
   * invoices paid and audit-log entries (conversions, deletions, approvals), newest first.
   */
  static async getActivities(orgId: string, limit = 12) {
    const db = await getDb();
    const { rows } = await db.query<{ id: string; type: string; title: string; detail: string; href: string | null; at: string }>(
      `select * from (
         select 'lead:' || lead_id as id, 'discovery' as type, 'Lead added' as title,
                business_name || coalesce(' (' || source || ')', '') as detail, '/leads/' || lead_id as href, created_at as at
           from public.leads where organization_id = $1
         union all
         select 'stage:' || e.event_id, 'stage', 'Moved to ' || e.to_stage,
                l.business_name || coalesce(' from ' || e.from_stage, ''), '/leads/' || e.lead_id, e.created_at
           from public.lead_stage_events e
           join public.leads l on l.lead_id = e.lead_id and l.organization_id = e.organization_id
          where e.organization_id = $1 and e.from_stage is not null
         union all
         select 'audit:' || a.audit_id, 'audit', 'Website audited',
                l.business_name || ': performance ' || round(a.performance_score) || ', SEO ' || round(a.seo_score),
                '/leads/' || a.lead_id, a.created_at
           from public.lead_audits a
           join public.leads l on l.lead_id = a.lead_id and l.organization_id = a.organization_id
          where a.organization_id = $1
         union all
         select 'client:' || client_id, 'project', 'Client added', name, '/clients', created_at
           from public.clients where organization_id = $1
         union all
         select 'paid:' || invoice_id, 'activity', 'Invoice paid',
                coalesce(invoice_number, invoice_id) || ' · ' || coalesce(client_name, '') || ' · ' || currency || ' ' || amount,
                '/billing', paid_at
           from public.invoices where organization_id = $1 and status = 'Paid' and paid_at is not null
         union all
         select 'log:' || audit_id, 'activity', action, resource, null, created_at
           from public.audit_logs where organization_id = $1
       ) feed order by at desc limit $2`,
      [orgId, limit]
    );
    const label: Record<string, string> = {
      "lead.converted": "Lead converted to client",
      "lead.deleted": "Lead deleted",
      "agent_run.approved": "Agent run approved",
    };
    return rows.map((r) => ({
      id: r.id,
      type: r.type,
      title: label[r.title] ?? r.title,
      detail: r.detail,
      href: r.href,
      time: new Date(r.at).toISOString(),
    }));
  }
}
