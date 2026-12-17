"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { ArrowLeft, Compass, ExternalLink, Globe, Loader2, Phone } from "lucide-react";
import { bodyError, money, primaryButton, secondaryButton } from "@/features/business/model";
import { EmptyState } from "@/features/business/ui";

interface CategoryLead {
  leadId: string;
  businessName: string;
  category: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  stage: string;
  opportunityScore: number | null;
  source: string | null;
}

interface DirectoryPayload {
  selectedCategory: { slug: string; label: string; defaultQuery: string; subcategories: string[] } | null;
  categories: Array<{ slug: string; label: string; total: number; qualified: number; uncontacted: number; converted: number }>;
  leads: CategoryLead[];
  serviceRecommendations: Array<{ id: string | null; name: string; basePrice: number | null; inCatalog: boolean; reason: string }>;
}

export default function CategoryDirectoryDetailPage({ params }: { params: Promise<{ category: string }> }) {
  const { category } = use(params);
  const [data, setData] = useState<DirectoryPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/discovery/directory?category=${encodeURIComponent(category)}`, { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(bodyError(d, "Could not load category"));
        setData(d);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load category"))
      .finally(() => setLoading(false));
  }, [category]);

  const stat = data?.categories.find((c) => c.slug === (data.selectedCategory?.slug ?? category));

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/lead-discovery" className="text-xs text-gray-500 hover:text-black inline-flex items-center gap-1 mb-1">
            <ArrowLeft size={12} /> All categories
          </Link>
          <h1 className="font-serif text-2xl font-bold text-[#101413]">
            {data?.selectedCategory?.label ?? category}
          </h1>
          {data?.selectedCategory && (
            <p className="text-xs text-gray-500 mt-0.5">{data.selectedCategory.subcategories.join(" · ")}</p>
          )}
        </div>
        <Link href={`/map-explorer?category=${encodeURIComponent(data?.selectedCategory?.slug ?? category)}`} className={primaryButton}>
          <Compass size={14} /> Discover more on Map
        </Link>
      </div>

      {error && <p className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">{error}</p>}

      {loading ? (
        <div className="py-12 flex items-center justify-center text-gray-500 text-xs gap-2">
          <Loader2 size={15} className="animate-spin" /> Loading category records...
        </div>
      ) : data ? (
        <>
          {stat && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: "Saved leads", value: stat.total },
                { label: "Qualified+", value: stat.qualified },
                { label: "Uncontacted", value: stat.uncontacted },
                { label: "Converted", value: stat.converted },
              ].map((kpi) => (
                <div key={kpi.label} className="bg-white rounded-2xl border border-gray-200 p-4">
                  <p className="text-[11px] font-semibold text-gray-500">{kpi.label}</p>
                  <p className="text-2xl font-bold text-[#101413] mt-1">{kpi.value}</p>
                </div>
              ))}
            </div>
          )}

          {/* Recommended Packages */}
          <section className="bg-white rounded-2xl border border-gray-200 p-4 space-y-2">
            <h2 className="text-sm font-bold text-[#101413]">Matching AgencyOS Services</h2>
            <div className="grid gap-2 sm:grid-cols-3">
              {data.serviceRecommendations.map((s, idx) => (
                <div key={idx} className="p-3 rounded-xl border border-gray-100 bg-gray-50 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-[#101413]">{s.name}</span>
                    <span className="text-[11px] font-bold text-[#0da66c]">
                      {s.inCatalog && s.basePrice !== null ? money(s.basePrice) : "Suggested"}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1">{s.reason}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Leads in Category */}
          <section className="bg-white rounded-2xl border border-gray-200 p-4">
            <h2 className="text-sm font-bold text-[#101413] mb-3">Saved Leads ({data.leads.length})</h2>
            {data.leads.length === 0 ? (
              <EmptyState
                icon={<Compass size={18} />}
                title="No saved leads in this category yet"
                body="Search businesses on the interactive map and save qualified prospects into your CRM."
                action={
                  <Link href={`/map-explorer?category=${encodeURIComponent(data.selectedCategory?.slug ?? category)}`} className={secondaryButton}>
                    Open Map Explorer
                  </Link>
                }
              />
            ) : (
              <div className="divide-y divide-gray-100">
                {data.leads.map((l) => (
                  <div key={l.leadId} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <Link href={`/leads/${l.leadId}`} className="font-bold text-[#101413] hover:underline inline-flex items-center gap-1">
                        {l.businessName} <ExternalLink size={11} />
                      </Link>
                      <p className="text-[11px] text-gray-500">
                        {[l.city, l.stage, l.source].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-gray-600">
                      <span>{l.phone ? <span className="inline-flex items-center gap-1"><Phone size={11} /> {l.phone}</span> : "Phone unavailable"}</span>
                      <span>{l.website ? <span className="inline-flex items-center gap-1"><Globe size={11} /> {l.website.replace(/^https?:\/\/(www\.)?/, "")}</span> : "No website"}</span>
                      {l.opportunityScore !== null && <span className="font-bold text-[#0da66c]">{Math.round(l.opportunityScore)}/100</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
