"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Compass, Layers, Loader2 } from "lucide-react";
import { bodyError, primaryButton } from "@/features/business/model";

interface DirectoryCategory {
  slug: string;
  label: string;
  defaultQuery: string;
  subcategories: string[];
  pinColor: string;
  total: number;
  qualified: number;
  uncontacted: number;
  converted: number;
}

export default function LeadDiscoveryDirectoryIndexPage() {
  const [categories, setCategories] = useState<DirectoryCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/discovery/directory", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(bodyError(d, "Could not load directory"));
        setCategories(d.categories ?? []);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load directory"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#101413]">Business Directory</h1>
          <p className="text-xs text-gray-500 mt-1">
            Industry-wise breakdown of your discovered and saved CRM prospects. Open any category to inspect leads, services, and launch targeted map prospecting.
          </p>
        </div>
        <Link href="/map-explorer" className={primaryButton}>
          <Compass size={14} /> Open Map Explorer
        </Link>
      </header>

      {error && <p className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">{error}</p>}
      {loading ? (
        <div className="py-12 flex items-center justify-center text-gray-500 text-xs gap-2">
          <Loader2 size={15} className="animate-spin" /> Loading category directory...
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((cat) => (
            <Link
              key={cat.slug}
              href={`/lead-discovery/${cat.slug}`}
              className="bg-white rounded-2xl border border-gray-200 p-4 hover:border-[#0da66c] transition-colors flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-sm font-bold text-[#101413]">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cat.pinColor }} />
                  {cat.label}
                </span>
                <ArrowRight size={14} className="text-gray-400" />
              </div>
              <p className="text-[11px] text-gray-500 line-clamp-2">{cat.subcategories.join(" · ")}</p>
              <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-gray-100 text-center text-[11px]">
                <div>
                  <p className="font-bold text-[#101413]">{cat.total}</p>
                  <p className="text-[10px] text-gray-400">Saved</p>
                </div>
                <div>
                  <p className="font-bold text-emerald-700">{cat.qualified}</p>
                  <p className="text-[10px] text-gray-400">Qualified</p>
                </div>
                <div>
                  <p className="font-bold text-amber-700">{cat.uncontacted}</p>
                  <p className="text-[10px] text-gray-400">New</p>
                </div>
                <div>
                  <p className="font-bold text-sky-700">{cat.converted}</p>
                  <p className="text-[10px] text-gray-400">Won</p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-gray-200 p-4 flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-2 text-gray-600">
          <Layers size={14} className="text-[#0da66c]" /> Service recommendations match your configured packages in AgencyOS.
        </span>
        <Link href="/templates" className="font-semibold underline text-[#101413]">
          Manage Service Packages
        </Link>
      </div>
    </div>
  );
}
