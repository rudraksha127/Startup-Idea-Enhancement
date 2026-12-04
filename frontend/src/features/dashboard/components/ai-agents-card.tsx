"use client";

import Link from "next/link";
import { ArrowRight, Bot } from "lucide-react";

export interface AgentActivity {
  agentId: string;
  name: string;
  role: string;
  lastStatus: string;
  lastRunAt: string;
  runsToday: number;
}

const STATUS_STYLE: Record<string, string> = {
  COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  FAILED: "bg-red-50 text-red-700 border-red-200",
  PAUSED: "bg-amber-50 text-amber-800 border-amber-200",
  RUNNING: "bg-blue-50 text-blue-700 border-blue-200",
};

/** Agents that have actually run in this workspace, from stored executions. Nothing is shown as "active" without a run. */
export function AIAgentsCard({ agents }: { agents?: AgentActivity[] }) {
  const list = Array.isArray(agents) ? agents : [];

  return (
    <div className="p-5 rounded-xl bg-white dark:bg-[#151D1A] border border-[#E7E7E2] dark:border-[#22302B] shadow-xs">
      <div className="flex items-center justify-between mb-3.5">
        <div className="flex items-center gap-2">
          <Bot size={16} className="text-gray-500" />
          <h3 className="text-sm font-bold text-[#171918] dark:text-white">Agent runs</h3>
        </div>
        <Link href="/ai-agents" className="text-xs font-semibold text-gray-500 hover:text-[#171918] inline-flex items-center gap-1">
          Agents <ArrowRight size={12} />
        </Link>
      </div>

      {list.length === 0 ? (
        <p className="text-xs text-gray-400 py-4 text-center">
          No agent has run in this workspace yet. Runs and their results will be listed here.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {list.map((a) => (
            <Link
              key={a.agentId}
              href={`/ai-agents?agent=${encodeURIComponent(a.agentId)}`}
              className="p-3 rounded-lg bg-[#FAF9F6] dark:bg-[#121816] border border-gray-100 dark:border-[#22302B] hover:border-emerald-300 space-y-1"
            >
              <p className="font-bold text-[11px] text-[#171918] dark:text-white truncate">{a.name}</p>
              {a.role && <p className="text-[10px] text-gray-500 truncate">{a.role}</p>}
              <div className="flex items-center justify-between gap-2 text-[10px] text-gray-500">
                <span className={`px-1.5 py-0.5 rounded-full border font-semibold ${STATUS_STYLE[a.lastStatus] ?? "bg-gray-100 text-gray-600 border-gray-200"}`}>
                  {a.lastStatus.toLowerCase()}
                </span>
                <span>{a.runsToday} today</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
