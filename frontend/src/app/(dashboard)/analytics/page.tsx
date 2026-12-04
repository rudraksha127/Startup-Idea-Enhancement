"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, BarChart3, Loader2, RefreshCw } from "lucide-react";
import { bodyError, money, secondaryButton } from "@/features/business/model";

type Range = "30d" | "90d" | "12m" | "all";
const RANGES: { value: Range; label: string }[] = [
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "12m", label: "12 months" },
  { value: "all", label: "All time" },
];

interface Analytics {
  range: Range;
  generatedAt: string;
  kpis: {
    totalLeads: number;
    leadsAdded: number;
    won: number;
    lost: number;
    winRate: number | null;
    messagesSent: number;
    replyRate: number | null;
    activeProjects: number;
  };
  funnel: { stage: string; count: number; percentage: number | null }[];
  movements: { qualified: number; meetings: number; won: number; lost: number };
  sources: { source: string; leads: number; won: number; lost: number; winRate: number | null }[];
  categories: { name: string; n: number }[];
  cities: { name: string; n: number }[];
  outreach: {
    drafted: number;
    awaitingApproval: number;
    approved: number;
    sent: number;
    replied: number;
    positiveReplies: number;
    replyRate: number | null;
    optOuts: number;
  };
  channelPerformance: { channel: string; sent: number; replied: number; replyRate: number | null }[];
  revenue: {
    paid: { currency: string; amount: number; invoices: number; average: number }[];
    outstanding: { currency: string; amount: number; overdue: number }[];
    chartCurrency: string | null;
    monthly: { month: string; amount: number }[];
    topClients: { name: string; currency: string; amount: number }[];
  };
  projects: { active: number; onHold: number; completed: number; cancelled: number; activeBudget: number };
}

const rate = (v: number | null) => (v === null ? "—" : `${v}%`);
const monthName = (key: string) => new Date(`${key}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={`bg-white rounded-2xl border border-gray-200 p-5 ${className}`}>
      <h2 className="text-sm font-bold text-[#101413] mb-3">{title}</h2>
      {children}
    </section>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 p-4">
      <p className="text-[11px] font-semibold text-gray-500">{label}</p>
      <p className="text-2xl font-bold text-[#101413] mt-1">{value}</p>
      {hint && <p className="text-[11px] text-gray-400 mt-0.5">{hint}</p>}
    </div>
  );
}

function Bar({ label, value, max, right }: { label: string; value: number; max: number; right: string }) {
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="w-28 shrink-0 truncate text-gray-700" title={label}>
        {label}
      </span>
      <div className="flex-1 h-2.5 rounded-full bg-gray-100 overflow-hidden">
        <div className="h-full rounded-full bg-[#0da66c]" style={{ width: `${max > 0 ? Math.max((value / max) * 100, value > 0 ? 2 : 0) : 0}%` }} />
      </div>
      <span className="w-20 text-right font-semibold text-[#101413] shrink-0">{right}</span>
    </div>
  );
}

const Empty = ({ text }: { text: string }) => <p className="text-xs text-gray-500">{text}</p>;

export default function AnalyticsPage() {
  const [range, setRange] = useState<Range>("30d");
  const [data, setData] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/analytics/overview?range=${range}`, { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(body, "Could not load analytics"));
      setData(body.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load analytics");
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  const rangeLabel = RANGES.find((r) => r.value === range)?.label.toLowerCase();
  const d = data;

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#101413]">Analytics</h1>
          <p className="text-xs text-gray-500 mt-1">Counted from your stored leads, messages, invoices and projects. Nothing is estimated.</p>
        </div>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Time range" className="flex gap-1">
            {RANGES.map((r) => (
              <button
                key={r.value}
                onClick={() => setRange(r.value)}
                aria-pressed={range === r.value}
                className={`h-8 px-3 rounded-lg text-xs font-semibold border ${
                  range === r.value ? "bg-[#101513] text-white border-[#101513]" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button className={secondaryButton} onClick={load} disabled={loading} aria-label="Refresh">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </header>

      {error && (
        <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle size={15} /> {error}
        </p>
      )}

      {!d ? (
        loading && (
          <p className="flex items-center gap-2 text-sm text-gray-500">
            <Loader2 size={16} className="animate-spin" /> Loading…
          </p>
        )
      ) : d.kpis.totalLeads === 0 && d.revenue.paid.length === 0 && d.outreach.sent === 0 ? (
        <section className="bg-white rounded-2xl border border-gray-200 py-14 px-6 text-center flex flex-col items-center">
          <BarChart3 size={22} className="text-gray-400 mb-3" />
          <p className="text-sm font-bold text-[#101413]">Nothing to measure yet</p>
          <p className="text-xs text-gray-500 max-w-sm mt-1">
            Add leads, send approved messages and record invoices; the numbers here come only from those records.
          </p>
          <Link href="/leads" className="mt-4 text-xs font-semibold underline">
            Go to leads
          </Link>
        </section>
      ) : (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Kpi label={`Leads added (${rangeLabel})`} value={d.kpis.leadsAdded} hint={`${d.kpis.totalLeads} in total`} />
            <Kpi label="Win rate (closed leads)" value={rate(d.kpis.winRate)} hint={`${d.kpis.won} won · ${d.kpis.lost} lost`} />
            <Kpi label={`Messages sent (${rangeLabel})`} value={d.kpis.messagesSent} hint={`Reply rate ${rate(d.kpis.replyRate)}`} />
            <Kpi label="Active projects" value={d.kpis.activeProjects} hint={d.projects.activeBudget > 0 ? `${money(d.projects.activeBudget, "INR")} budgeted` : undefined} />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Pipeline today">
              <div className="space-y-2.5">
                {d.funnel.map((f) => (
                  <Bar key={f.stage} label={f.stage} value={f.count} max={d.funnel[0]?.count ?? 0} right={`${f.count}${f.percentage !== null ? ` · ${f.percentage}%` : ""}`} />
                ))}
              </div>
              <p className="text-[11px] text-gray-400 mt-3">
                Leads at each step or beyond it. In this period: {d.movements.qualified} qualified, {d.movements.meetings} reached a meeting, {d.movements.won} won, {d.movements.lost} lost.
              </p>
            </Card>

            <Card title={`Outreach (${rangeLabel})`}>
              <dl className="grid grid-cols-3 gap-3 text-xs mb-4">
                {[
                  ["Drafted", d.outreach.drafted],
                  ["Approved", d.outreach.approved],
                  ["Awaiting approval", d.outreach.awaitingApproval],
                  ["Sent", d.outreach.sent],
                  ["Replied", d.outreach.replied],
                  ["Interested / asked", d.outreach.positiveReplies],
                ].map(([k, v]) => (
                  <div key={k as string}>
                    <dt className="text-gray-500">{k}</dt>
                    <dd className="text-lg font-bold text-[#101413]">{v}</dd>
                  </div>
                ))}
              </dl>
              {d.channelPerformance.length === 0 ? (
                <Empty text="No messages sent in this period." />
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-gray-500">
                      <th className="font-semibold pb-1">Channel</th>
                      <th className="font-semibold pb-1 text-right">Sent</th>
                      <th className="font-semibold pb-1 text-right">Replied</th>
                      <th className="font-semibold pb-1 text-right">Reply rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.channelPerformance.map((c) => (
                      <tr key={c.channel} className="border-t border-gray-100">
                        <td className="py-1.5">{c.channel}</td>
                        <td className="py-1.5 text-right">{c.sent}</td>
                        <td className="py-1.5 text-right">{c.replied}</td>
                        <td className="py-1.5 text-right font-semibold">{rate(c.replyRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="text-[11px] text-gray-400 mt-3">{d.outreach.optOuts} contact(s) on your opt-out list.</p>
            </Card>

            <Card title="Revenue">
              {d.revenue.paid.length === 0 && d.revenue.outstanding.length === 0 ? (
                <Empty text="No paid or outstanding invoices yet." />
              ) : (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <p className="text-gray-500">Paid ({rangeLabel})</p>
                      {d.revenue.paid.length === 0 ? (
                        <p className="text-lg font-bold">—</p>
                      ) : (
                        d.revenue.paid.map((p) => (
                          <p key={p.currency} className="text-lg font-bold text-[#101413]">
                            {money(p.amount, p.currency)}{" "}
                            <span className="text-[11px] font-normal text-gray-500">
                              {p.invoices} invoice{p.invoices === 1 ? "" : "s"}, avg {money(p.average, p.currency)}
                            </span>
                          </p>
                        ))
                      )}
                    </div>
                    <div>
                      <p className="text-gray-500">Outstanding now</p>
                      {d.revenue.outstanding.length === 0 ? (
                        <p className="text-lg font-bold">—</p>
                      ) : (
                        d.revenue.outstanding.map((o) => (
                          <p key={o.currency} className="text-lg font-bold text-[#101413]">
                            {money(o.amount, o.currency)}{" "}
                            {o.overdue > 0 && <span className="text-[11px] font-semibold text-red-700">{money(o.overdue, o.currency)} overdue</span>}
                          </p>
                        ))
                      )}
                    </div>
                  </div>
                  {d.revenue.chartCurrency && d.revenue.monthly.some((m) => m.amount > 0) && (
                    <div>
                      <p className="text-[11px] text-gray-500 mb-2">Paid per month, last 12 months ({d.revenue.chartCurrency})</p>
                      <div className="flex items-end gap-1 h-28" role="img" aria-label="Paid revenue per month">
                        {d.revenue.monthly.map((m) => {
                          const max = Math.max(...d.revenue.monthly.map((x) => x.amount));
                          return (
                            <div key={m.month} className="flex-1 flex flex-col items-center gap-1 h-full justify-end" title={`${monthName(m.month)}: ${money(m.amount, d.revenue.chartCurrency!)}`}>
                              <div className="w-full rounded-t bg-[#0da66c]" style={{ height: `${max > 0 ? (m.amount / max) * 100 : 0}%`, minHeight: m.amount > 0 ? 3 : 0 }} />
                              <span className="text-[9px] text-gray-400">{monthName(m.month).split(" ")[0]}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  {d.revenue.topClients.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[11px] text-gray-500">Top paying clients ({rangeLabel})</p>
                      {d.revenue.topClients.map((c) => (
                        <Bar key={`${c.name}-${c.currency}`} label={c.name} value={c.amount} max={d.revenue.topClients[0].amount} right={money(c.amount, c.currency)} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Card>

            <Card title={`Where leads come from (${rangeLabel})`}>
              {d.sources.length === 0 ? (
                <Empty text="No leads added in this period." />
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-gray-500">
                      <th className="font-semibold pb-1">Source</th>
                      <th className="font-semibold pb-1 text-right">Leads</th>
                      <th className="font-semibold pb-1 text-right">Won</th>
                      <th className="font-semibold pb-1 text-right">Win rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.sources.map((s) => (
                      <tr key={s.source} className="border-t border-gray-100">
                        <td className="py-1.5">{s.source}</td>
                        <td className="py-1.5 text-right">{s.leads}</td>
                        <td className="py-1.5 text-right">{s.won}</td>
                        <td className="py-1.5 text-right font-semibold">{rate(s.winRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="text-[11px] text-gray-400 mt-2">Win rate counts only leads that are already won or lost.</p>
            </Card>

            <Card title={`Lead categories (${rangeLabel})`}>
              {d.categories.length === 0 ? (
                <Empty text="No leads added in this period." />
              ) : (
                <div className="space-y-2">
                  {d.categories.map((c) => (
                    <Bar key={c.name} label={c.name} value={c.n} max={d.categories[0].n} right={String(c.n)} />
                  ))}
                </div>
              )}
            </Card>

            <Card title={`Lead locations (${rangeLabel})`}>
              {d.cities.length === 0 ? (
                <Empty text="No leads added in this period." />
              ) : (
                <div className="space-y-2">
                  {d.cities.map((c) => (
                    <Bar key={c.name} label={c.name} value={c.n} max={d.cities[0].n} right={String(c.n)} />
                  ))}
                </div>
              )}
            </Card>
          </div>

          <p className="text-[11px] text-gray-400">
            Projects: {d.projects.active} active, {d.projects.onHold} on hold, {d.projects.completed} completed, {d.projects.cancelled} cancelled. Updated{" "}
            {new Date(d.generatedAt).toLocaleString("en-IN")}.
          </p>
        </>
      )}
    </div>
  );
}
