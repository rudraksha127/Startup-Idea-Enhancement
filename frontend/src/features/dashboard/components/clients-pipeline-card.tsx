"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Briefcase } from "lucide-react";

interface PipelineClient {
  clientId: string;
  name: string;
  type?: string;
  status: string;
  totalValue: number;
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** The most recent clients, with their recorded deal value (₹0 when none was entered). */
export function ClientsPipelineCard() {
  const [clients, setClients] = useState<PipelineClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/clients?limit=4", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const json = await res.json();
        setClients(Array.isArray(json.data) ? json.data : []);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-5 rounded-xl bg-white dark:bg-[#151D1A] border border-[#E7E7E2] dark:border-[#22302B] shadow-xs">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-bold text-[#171918] dark:text-white">Clients</h3>
        <Link
          href="/clients"
          className="text-xs font-semibold text-[#10251f] hover:text-[#0da66c] dark:text-emerald-400 inline-flex items-center gap-1 transition-colors"
        >
          View All <ArrowRight size={12} />
        </Link>
      </div>

      {loading ? (
        <div className="py-8 text-center text-xs text-gray-400">Loading clients…</div>
      ) : failed ? (
        <div className="py-8 text-center text-xs text-red-700">Could not load clients.</div>
      ) : clients.length === 0 ? (
        <div className="py-8 text-center flex flex-col items-center justify-center">
          <div className="w-10 h-10 rounded-full bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 flex items-center justify-center text-blue-600 mb-2">
            <Briefcase size={18} />
          </div>
          <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">No clients yet</p>
          <p className="text-[11px] text-gray-400 mt-0.5 mb-3">Convert a lead at Meeting or later to create a client.</p>
          <Link
            href="/leads"
            className="px-3 py-1 rounded-md bg-[#111614] hover:bg-black text-white text-[11px] font-semibold transition-colors shadow-2xs"
          >
            Explore Leads →
          </Link>
        </div>
      ) : (
        <div className="divide-y divide-[#F2F2EE] dark:divide-[#1C2723]">
          {clients.slice(0, 4).map((c) => (
            <Link
              key={c.clientId}
              href="/clients"
              className="py-2.5 px-2 -mx-2 rounded-lg flex items-center justify-between hover:bg-gray-50 dark:hover:bg-[#1D2523] transition-colors group cursor-pointer"
            >
              <div>
                <p className="text-xs font-bold text-[#171918] dark:text-white group-hover:text-emerald-600 transition-colors">{c.name}</p>
                <p className="text-[11px] text-gray-400">{[c.type, c.status].filter(Boolean).join(" · ")}</p>
              </div>
              <span className="text-xs font-bold text-gray-700 dark:text-gray-300">
                {inr(c.totalValue ?? 0)}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
