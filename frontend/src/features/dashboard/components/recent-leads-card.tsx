"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Compass } from "lucide-react";
import { LeadStageBadge } from "@/features/leads/components/lead-stage";
import type { Lead } from "@/features/leads/lead-model";

export function RecentLeadsCard() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/leads?limit=5", { cache: "no-store" });
        if (!res.ok) {
          setError(true);
          return;
        }
        const data = await res.json();
        setLeads(Array.isArray(data.leads) ? data.leads : []);
      } catch {
        setError(true);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  return (
    <div className="p-5 rounded-xl bg-white dark:bg-[#151D1A] border border-[#E7E7E2] dark:border-[#22302B] shadow-xs">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold text-[#171918] dark:text-white">Recent Leads</h3>
        <Link
          href="/leads"
          className="text-xs font-semibold text-[#10251f] hover:text-[#0da66c] dark:text-emerald-400 inline-flex items-center gap-1 transition-colors"
        >
          View All <ArrowRight size={12} />
        </Link>
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs text-gray-400">Loading recent leads...</div>
      ) : error ? (
        <div className="py-8 text-center text-xs text-red-700">Could not load leads.</div>
      ) : leads.length === 0 ? (
        <div className="py-8 text-center flex flex-col items-center justify-center">
          <div className="w-10 h-10 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-600 mb-2">
            <Compass size={18} />
          </div>
          <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">No leads in pipeline yet</p>
          <p className="text-[11px] text-gray-400 mt-0.5 mb-3">Find businesses on the map or add a lead by hand.</p>
          <Link
            href="/map-explorer"
            className="px-3 py-1 rounded-md bg-[#111614] hover:bg-black text-white text-[11px] font-semibold transition-colors shadow-2xs"
          >
            Open Map Explorer →
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-[#F2F2EE] dark:divide-[#1C2723]">
          {leads.map((lead) => (
            <Link
              key={lead.id}
              href={`/leads/${encodeURIComponent(lead.id)}`}
              className="py-2.5 px-2 -mx-2 rounded-lg flex items-center justify-between gap-2 hover:bg-gray-50 dark:hover:bg-[#1D2523] transition-colors group"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#171918] dark:text-white group-hover:text-emerald-600 transition-colors truncate">{lead.businessName}</p>
                <p className="text-[11px] text-gray-400 truncate">{[lead.category, lead.city].filter(Boolean).join(" • ") || lead.source}</p>
              </div>
              <LeadStageBadge stage={lead.stage} />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
