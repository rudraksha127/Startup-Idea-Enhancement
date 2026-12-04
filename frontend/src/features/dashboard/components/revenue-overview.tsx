"use client";

import Link from "next/link";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { TrendingUp, TrendingDown, CreditCard } from "lucide-react";
import { WHITE_TOOLTIP_STYLE } from "@/lib/chart-theme";

interface MonthlyRevenue {
  month: string;
  amount: number;
}

interface RevenueOverviewProps {
  totalFormatted?: string;
  outstandingFormatted?: string;
  /** Paid this month vs last month, or null when last month had nothing paid. */
  trend?: string | null;
  data?: MonthlyRevenue[];
}

/** Paid and outstanding invoice totals from stored invoices, with paid amounts by month. */
export function RevenueOverview({ totalFormatted = "₹0", outstandingFormatted, trend = null, data }: RevenueOverviewProps) {
  const chartData = Array.isArray(data) ? data : [];
  const hasData = chartData.some((d) => d.amount > 0);
  const down = trend?.startsWith("-");

  return (
    <div className="p-5 rounded-xl bg-white dark:bg-[#151D1A] border border-[#E7E7E2] dark:border-[#22302B] shadow-xs relative flex flex-col justify-between min-h-[260px]">
      <div>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-bold text-[#171918] dark:text-white">Revenue Overview</h3>
          <span className="text-[11px] text-gray-400">Last 6 months</span>
        </div>

        <div className="flex items-baseline gap-2.5 mb-1">
          <span className="text-2xl font-bold tracking-tight text-[#171918] dark:text-white">
            {totalFormatted}
          </span>
          {trend && (
            <span
              title="Paid this month compared with last month"
              className={`inline-flex items-center text-[10px] font-bold px-1.5 rounded-full border ${
                down ? "text-red-700 bg-red-50 border-red-200" : "text-emerald-700 bg-emerald-50 border-emerald-200"
              }`}
            >
              {down ? <TrendingDown size={10} className="mr-0.5" /> : <TrendingUp size={10} className="mr-0.5" />}
              {trend}
            </span>
          )}
        </div>
        <p className="text-[11px] text-[#68717D] dark:text-[#9AA29E] mb-3">
          Paid invoices{outstandingFormatted && outstandingFormatted !== "₹0" ? ` · ${outstandingFormatted} outstanding` : ""}
        </p>
      </div>

      {!hasData ? (
        <div className="flex-1 flex flex-col items-center justify-center py-6 text-center">
          <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 flex items-center justify-center text-emerald-600 dark:text-emerald-400 mb-2">
            <CreditCard size={16} />
          </div>
          <p className="text-xs font-semibold text-[#171918] dark:text-white">
            No paid invoices yet
          </p>
          <p className="text-[11px] text-gray-400 dark:text-gray-500 max-w-xs mt-0.5 mb-2.5">
            Invoices marked paid are totalled here by month.
          </p>
          <Link
            href="/billing"
            className="text-[11px] font-semibold text-[#10251f] dark:text-emerald-400 hover:underline"
          >
            Go to billing →
          </Link>
        </div>
      ) : (
        <div className="h-40 w-full pt-1">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              <XAxis dataKey="month" stroke="#A0A6A3" fontSize={10} tickLine={false} />
              <YAxis stroke="#A0A6A3" fontSize={10} tickLine={false} tickFormatter={(v) => `₹${v / 1000}k`} />
              <Tooltip
                contentStyle={WHITE_TOOLTIP_STYLE.contentStyle}
                itemStyle={WHITE_TOOLTIP_STYLE.itemStyle}
                labelStyle={WHITE_TOOLTIP_STYLE.labelStyle}
                formatter={(val: number) => [`₹${val.toLocaleString()}`, "Revenue"]}
              />
              <Bar dataKey="amount" fill="#93C5FD" radius={[4, 4, 0, 0]} activeBar={{ fill: "#3568E8" }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
