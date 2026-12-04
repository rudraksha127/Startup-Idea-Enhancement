import { getDb } from "../../infrastructure/persistence/sql/database.js";

const ORDER = ["Prospect", "Qualified", "Interested", "Meeting", "Requirements", "Proposal", "Negotiation", "Won"];
export const RANGES = { "30d": 30, "90d": 90, "12m": 365, all: null } as const;
export type Range = keyof typeof RANGES;

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** Last 12 month keys (YYYY-MM), oldest first. */
function monthKeys(now = new Date()): string[] {
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (11 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

/**
 * Business analytics computed from stored rows only. Rates are null when there is nothing to divide
 * by; nothing is estimated, projected or padded (no MRR/ARR: there are no subscriptions).
 */
export class AnalyticsService {
  static async getOverview(orgId: string, rangeInput = "30d") {
    const range: Range = rangeInput in RANGES ? (rangeInput as Range) : "30d";
    const days = RANGES[range];
    const since = days === null ? new Date(0) : new Date(Date.now() - days * 86_400_000);
    const db = await getDb();
    const q = <T>(sql: string, params: unknown[] = [orgId, since.toISOString()]) => db.query<T>(sql, params).then((r) => r.rows);

    const [stages, moves, sources, categories, cities, added, outreach, outreachChannels, positive, optOuts, paid, outstanding, monthly, topClients, projects] =
      await Promise.all([
        q<{ stage: string; n: number }>("select stage, count(*)::int as n from public.leads where organization_id = $1 group by stage", [orgId]),
        q<{ to_stage: string; n: number }>(
          `select to_stage, count(*)::int as n from public.lead_stage_events
            where organization_id = $1 and created_at >= $2 and from_stage is not null group by to_stage`
        ),
        q<{ source: string; leads: number; won: number; lost: number }>(
          `select source, count(*)::int as leads,
                  count(*) filter (where stage = 'Won')::int as won,
                  count(*) filter (where stage = 'Lost')::int as lost
             from public.leads where organization_id = $1 and created_at >= $2 group by source order by leads desc`
        ),
        q<{ name: string; n: number }>(
          `select coalesce(nullif(category, ''), 'Uncategorised') as name, count(*)::int as n from public.leads
            where organization_id = $1 and created_at >= $2 group by 1 order by n desc limit 8`
        ),
        q<{ name: string; n: number }>(
          `select coalesce(nullif(city, ''), 'Unknown') as name, count(*)::int as n from public.leads
            where organization_id = $1 and created_at >= $2 group by 1 order by n desc limit 8`
        ),
        q<{ n: number }>("select count(*)::int as n from public.leads where organization_id = $1 and created_at >= $2"),
        q<{ drafted: number; awaiting: number; approved: number; sent: number; replied: number }>(
          `select count(*) filter (where created_at >= $2)::int as drafted,
                  count(*) filter (where status = 'Pending_Approval')::int as awaiting,
                  count(*) filter (where approved_at >= $2)::int as approved,
                  count(*) filter (where sent_at >= $2)::int as sent,
                  count(*) filter (where sent_at >= $2 and status = 'Replied')::int as replied
             from public.outreach_messages where organization_id = $1`
        ),
        q<{ channel: string; sent: number; replied: number }>(
          `select channel, count(*)::int as sent, count(*) filter (where status = 'Replied')::int as replied
             from public.outreach_messages where organization_id = $1 and sent_at >= $2 group by channel order by sent desc`
        ),
        q<{ n: number }>(
          `select count(*)::int as n from public.replies
            where organization_id = $1 and received_at >= $2 and intent in ('POSITIVE_LEAD','INFORMATION_REQUEST')`
        ),
        q<{ n: number }>("select count(*)::int as n from public.suppressions where organization_id = $1", [orgId]),
        q<{ currency: string; amount: string; n: number }>(
          `select currency, sum(amount) as amount, count(*)::int as n from public.invoices
            where organization_id = $1 and status = 'Paid' and coalesce(paid_at, created_at) >= $2 group by currency order by 2 desc`
        ),
        q<{ currency: string; amount: string; overdue: string }>(
          `select currency, sum(amount) as amount, coalesce(sum(amount) filter (where status = 'Overdue' or due_date < now()), 0) as overdue
             from public.invoices where organization_id = $1 and status in ('Pending','Overdue') group by currency`,
          [orgId]
        ),
        q<{ m: string; currency: string; amount: string }>(
          `select to_char(coalesce(paid_at, created_at) at time zone 'UTC', 'YYYY-MM') as m, currency, sum(amount) as amount
             from public.invoices where organization_id = $1 and status = 'Paid'
              and coalesce(paid_at, created_at) >= date_trunc('month', now()) - interval '11 months'
            group by 1, 2`,
          [orgId]
        ),
        q<{ name: string; currency: string; amount: string }>(
          `select coalesce(client_name, client_id) as name, currency, sum(amount) as amount from public.invoices
            where organization_id = $1 and status = 'Paid' and coalesce(paid_at, created_at) >= $2
            group by 1, 2 order by 3 desc limit 5`
        ),
        q<{ status: string; n: number; budget: string }>(
          "select status, count(*)::int as n, coalesce(sum(budget), 0) as budget from public.projects where organization_id = $1 group by status",
          [orgId]
        ),
      ]);

    const byStage = Object.fromEntries(stages.map((r) => [r.stage, r.n]));
    const totalLeads = stages.reduce((s, r) => s + r.n, 0);
    const lost = byStage.Lost ?? 0;
    const reached = (stage: string) =>
      stages.filter((r) => r.stage !== "Lost" && ORDER.indexOf(r.stage) >= ORDER.indexOf(stage)).reduce((s, r) => s + r.n, 0);
    const won = byStage.Won ?? 0;
    const moved = Object.fromEntries(moves.map((r) => [r.to_stage, r.n]));
    const o = outreach[0] ?? { drafted: 0, awaiting: 0, approved: 0, sent: 0, replied: 0 };

    // The currency with the most paid revenue in the last 12 months drives the monthly chart.
    const totals = new Map<string, number>();
    for (const r of monthly) totals.set(r.currency, (totals.get(r.currency) ?? 0) + Number(r.amount));
    const chartCurrency = [...totals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const monthlyRevenue = chartCurrency
      ? monthKeys().map((m) => ({
          month: m,
          amount: Number(monthly.find((r) => r.m === m && r.currency === chartCurrency)?.amount ?? 0),
        }))
      : [];

    const projectBy = Object.fromEntries(projects.map((p) => [p.status, p]));

    return {
      range,
      since: days === null ? null : since.toISOString(),
      generatedAt: new Date().toISOString(),
      kpis: {
        totalLeads,
        leadsAdded: added[0]?.n ?? 0,
        won,
        lost,
        /** Of the leads that reached an outcome, the share that was won. Null until one has closed. */
        winRate: pct(won, won + lost),
        messagesSent: o.sent,
        replyRate: pct(o.replied, o.sent),
        activeProjects: projectBy.Active?.n ?? 0,
      },
      // Leads at each step today or beyond it. Lost leads count only as discovered.
      funnel: ORDER.filter((s) => s !== "Requirements" && s !== "Negotiation").map((stage) => ({
        stage,
        count: stage === "Prospect" ? totalLeads : reached(stage),
        percentage: pct(stage === "Prospect" ? totalLeads : reached(stage), totalLeads),
      })),
      leadsByStage: Object.fromEntries([...ORDER, "Lost"].map((s) => [s, byStage[s] ?? 0])),
      movements: { qualified: moved.Qualified ?? 0, meetings: moved.Meeting ?? 0, won: moved.Won ?? 0, lost: moved.Lost ?? 0 },
      sources: sources.map((s) => ({ source: s.source, leads: s.leads, won: s.won, lost: s.lost, winRate: pct(s.won, s.won + s.lost) })),
      categories,
      cities,
      outreach: {
        drafted: o.drafted,
        awaitingApproval: o.awaiting,
        approved: o.approved,
        sent: o.sent,
        replied: o.replied,
        positiveReplies: positive[0]?.n ?? 0,
        replyRate: pct(o.replied, o.sent),
        optOuts: optOuts[0]?.n ?? 0,
      },
      channelPerformance: outreachChannels.map((c) => ({ channel: c.channel, sent: c.sent, replied: c.replied, replyRate: pct(c.replied, c.sent) })),
      revenue: {
        paid: paid.map((p) => ({ currency: p.currency, amount: Number(p.amount), invoices: p.n, average: Math.round(Number(p.amount) / p.n) })),
        outstanding: outstanding.map((p) => ({ currency: p.currency, amount: Number(p.amount), overdue: Number(p.overdue) })),
        chartCurrency,
        monthly: monthlyRevenue,
        topClients: topClients.map((c) => ({ name: c.name, currency: c.currency, amount: Number(c.amount) })),
      },
      projects: {
        active: projectBy.Active?.n ?? 0,
        onHold: projectBy["On Hold"]?.n ?? 0,
        completed: projectBy.Completed?.n ?? 0,
        cancelled: projectBy.Cancelled?.n ?? 0,
        activeBudget: Number(projectBy.Active?.budget ?? 0),
      },
    };
  }
}
