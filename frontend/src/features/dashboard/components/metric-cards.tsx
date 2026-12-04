import Link from "next/link";
import { Users, Filter, CalendarCheck, Briefcase, TrendingUp, TrendingDown } from "lucide-react";

export interface DashboardMetrics {
  totalLeads: number;
  activePipeline: number;
  meetingOrLater: number;
  won: number;
  activeClients: number;
  leadsThisMonth: number;
  /** Change in leads added this month vs last month, or null when last month had none. */
  leadsTrend: string | null;
}

/** The four headline numbers, straight from stored rows. No sparkline: there is no series behind it. */
export function MetricCards({ metrics }: { metrics?: DashboardMetrics }) {
  const cards = [
    {
      title: "Total leads",
      value: metrics?.totalLeads ?? 0,
      note: metrics ? `${metrics.leadsThisMonth} added this month` : "",
      trend: metrics?.leadsTrend ?? null,
      icon: Users,
      color: "text-blue-600 bg-blue-50/80 border border-blue-100",
      href: "/leads",
    },
    {
      title: "Active pipeline",
      value: metrics?.activePipeline ?? 0,
      note: "Qualified to Negotiation",
      trend: null,
      icon: Filter,
      color: "text-sky-600 bg-sky-50/80 border border-sky-100",
      href: "/leads",
    },
    {
      title: "Meeting or later",
      value: metrics?.meetingOrLater ?? 0,
      note: "Meeting to Negotiation",
      trend: null,
      icon: CalendarCheck,
      color: "text-emerald-600 bg-emerald-50/80 border border-emerald-100",
      href: "/leads?stage=Meeting",
    },
    {
      title: "Active clients",
      value: metrics?.activeClients ?? 0,
      note: metrics ? `${metrics.won} leads won` : "",
      trend: null,
      icon: Briefcase,
      color: "text-indigo-600 bg-indigo-50/80 border border-indigo-100",
      href: "/clients",
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {cards.map((card) => {
        const Icon = card.icon;
        const down = card.trend?.startsWith("-");
        return (
          <Link
            key={card.title}
            href={card.href}
            className="p-5 rounded-xl bg-white dark:bg-[#151D1A] border border-[#E7E7E2] dark:border-[#22302B] shadow-2xs hover:shadow-md hover:border-gray-300 transition-all flex items-center gap-3.5 group"
          >
            <span className={`w-11 h-11 rounded-xl ${card.color} flex items-center justify-center shrink-0`}>
              <Icon size={18} />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-2xl font-bold tracking-tight text-[#171918] dark:text-white">
                  {card.value.toLocaleString("en-IN")}
                </span>
                {card.trend && (
                  <span
                    title="Leads added this month compared with last month"
                    className={`inline-flex items-center text-[10px] font-bold px-1.5 rounded-full border ${
                      down ? "text-red-700 bg-red-50 border-red-200" : "text-emerald-700 bg-emerald-50 border-emerald-200"
                    }`}
                  >
                    {down ? <TrendingDown size={10} className="mr-0.5" /> : <TrendingUp size={10} className="mr-0.5" />}
                    {card.trend}
                  </span>
                )}
              </div>
              <div className="text-xs text-[#68717D] dark:text-[#9AA29E] font-medium mt-0.5">{card.title}</div>
              {card.note && <div className="text-[10px] text-gray-400 truncate">{card.note}</div>}
            </div>
          </Link>
        );
      })}
    </div>
  );
}
