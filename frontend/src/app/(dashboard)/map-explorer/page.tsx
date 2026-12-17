"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Filter,
  Globe,
  Layers,
  Loader2,
  Map as MapIcon,
  MapPin,
  Phone,
  Plus,
  Radar,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
} from "lucide-react";
import { LiveInteractiveMap, type MapBusinessPin } from "@/components/maps/LiveInteractiveMap";
import { BusinessDetailModal } from "@/features/discovery/business-detail-modal";
import { INDUSTRIES, downloadProspectsCsv, type ExploredBusinessDto } from "@/features/discovery/catalog";
import { bodyError, inputClass, labelClass, primaryButton, secondaryButton } from "@/features/business/model";
import { EmptyState, useNotice } from "@/features/business/ui";

type ViewMode = "split" | "map" | "directory";
type DiscoveryProviderMode = "hybrid" | "auto" | "osm" | "google";

interface ExploreResponse {
  provider: "hybrid" | "osm" | "google";
  providerLabel: string;
  attribution: string;
  fallbackNotice?: string | null;
  capabilities?: {
    osm: boolean;
    google: boolean;
    googleCount: number;
    osmCount: number;
  aiReady?: boolean;
  websiteEnrichment?: boolean;
};
  excludedChainsCount?: number;
  excludedChainSample?: string[];
  places: ExploredBusinessDto[];
  categories: Array<{ slug: string; label: string; count: number; savedCount: number; pinColor: string }>;
  nextPageToken: string | null;
  totalFound: number;
}

function MapExplorerInner() {
  const searchParams = useSearchParams();
  const initialCategory = searchParams.get("category") || "gyms";
  const initialCity = searchParams.get("city") || "Indore";

  const { flash, view: notice } = useNotice();
  const [mapsConfigured, setMapsConfigured] = useState(false);

  // Search filters (Module A)
  const [country, setCountry] = useState("India");
  const [stateName, setStateName] = useState("Madhya Pradesh");
  const [city, setCity] = useState(initialCity);
  const [locality, setLocality] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>(initialCategory ? [initialCategory] : ["gyms"]);
  const [customQuery, setCustomQuery] = useState("");
  const [keywords, setKeywords] = useState("");
  const [radiusKm, setRadiusKm] = useState(15);
  const [limit, setLimit] = useState<25 | 50 | 100>(50);
  const [source, setSource] = useState<DiscoveryProviderMode>("hybrid");
  const [excludeChains, setExcludeChains] = useState(true);
  const [excludedBrandsInput, setExcludedBrandsInput] = useState("Cashify, Tanishq, CaratLane, Pizza Hut, Domino's, KFC, Starbucks, Croma, Reliance");

  // Layout & Map state (Module B & C)
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [filtersOpen, setFiltersOpen] = useState(true);
  const [mapMode, setMapMode] = useState<"map" | "satellite">("map");
  const [searchInArea, setSearchInArea] = useState(true);
  const [activeCategoryTab, setActiveCategoryTab] = useState<string>("all");

  // Results & Selection
  const [result, setResult] = useState<ExploreResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailBusiness, setDetailBusiness] = useState<ExploredBusinessDto | null>(null);
  const [autoInspectWebsite, setAutoInspectWebsite] = useState(false);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [savingId, setSavingId] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);

  useEffect(() => {
    fetch("/api/maps/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setMapsConfigured(Boolean(d.configured)))
      .catch(() => undefined);
  }, []);

  const toggleCategory = (slug: string) => {
    setSelectedCategories((prev) => (prev.includes(slug) ? prev.filter((x) => x !== slug) : [...prev, slug]));
  };

  const runSearch = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      if (!city.trim()) {
        flash("error", "Enter a city name first (e.g. Indore)");
        return;
      }
      setSearching(true);
      setError(null);
      setCheckedIds(new Set());
      setActiveCategoryTab("all");
      try {
        const res = await fetch("/api/discovery/explore", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            country: country.trim() || undefined,
            state: stateName.trim() || undefined,
            city: city.trim(),
            locality: locality.trim() || undefined,
            categories: selectedCategories,
            query: customQuery.trim() || undefined,
            keywords: keywords.trim() || undefined,
            radiusKm,
            limit,
            source,
            excludeChains,
            excludedBrands: excludedBrandsInput
              .split(",")
              .map((s) => s.trim())
              .filter((s) => s.length >= 2),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(bodyError(data, "Business discovery failed"));
        const payload = data as ExploreResponse;
        setResult(payload);
        setSelectedId(payload.places[0]?.id ?? null);
        flash("ok", `Found ${payload.places.length} businesses via ${payload.providerLabel}`);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Business discovery failed");
      } finally {
        setSearching(false);
      }
    },
    [city, locality, stateName, country, selectedCategories, customQuery, keywords, radiusKm, limit, source, excludeChains, excludedBrandsInput, flash]
  );

  const visiblePlaces = useMemo(() => {
    if (!result) return [];
    if (activeCategoryTab === "all") return result.places;
    return result.places.filter((p) => (p.categorySlug ?? p.categoryLabel) === activeCategoryTab);
  }, [result, activeCategoryTab]);

  const mapPins = useMemo<MapBusinessPin[]>(() => {
    return visiblePlaces.map((p) => ({
      id: p.id,
      name: p.name,
      category: p.categoryLabel,
      rating: p.rating,
      reviewCount: p.reviewCount,
      address: p.address ?? p.city,
      phone: p.phone,
      website: p.website,
      source: p.source,
      alreadyLead: p.alreadyLead,
      leadId: p.leadId,
      opportunityScore: p.qualification.score,
      pinColor: INDUSTRIES.find((i) => i.slug === p.categorySlug)?.pinColor,
      location: p.location,
    }));
  }, [visiblePlaces]);

  const selectedPin = useMemo(() => mapPins.find((p) => p.id === selectedId) ?? null, [mapPins, selectedId]);

  const markSavedInState = useCallback((savedMap: Map<string, string>) => {
    setResult((prev) =>
      prev
        ? {
            ...prev,
            places: prev.places.map((p) => (savedMap.has(p.id) ? { ...p, alreadyLead: true, leadId: savedMap.get(p.id) ?? p.leadId } : p)),
          }
        : prev
    );
    setDetailBusiness((prev) =>
      prev && savedMap.has(prev.id) ? { ...prev, alreadyLead: true, leadId: savedMap.get(prev.id) ?? prev.leadId } : prev
    );
  }, []);

  const saveOneToCrm = useCallback(
    async (biz: ExploredBusinessDto | MapBusinessPin) => {
      const full = result?.places.find((p) => p.id === biz.id);
      if (!full) return;
      setSavingId(full.id);
      try {
        const res = await fetch("/api/discovery/save-bulk", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            items: [
              {
                id: full.id,
                source: full.source,
                name: full.name,
                category: full.categoryLabel,
                city: full.city,
                address: full.address,
                phone: full.phone,
                email: full.email,
                website: full.website,
                osmId: full.osmId,
                googlePlaceId: full.googlePlaceId,
              },
            ],
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(bodyError(data, "Could not save lead"));
        const first = data.results?.[0];
        if (first?.leadId) markSavedInState(new Map([[full.id, first.leadId]]));
        flash("ok", first?.status === "duplicate" ? `${full.name} is already in your CRM` : `${full.name} saved to CRM`);
      } catch (err) {
        flash("error", err instanceof Error ? err.message : "Could not save lead");
      } finally {
        setSavingId(null);
      }
    },
    [result, markSavedInState, flash]
  );

  const saveSelectedBulk = async () => {
    if (!result) return;
    const targets = result.places.filter((p) => checkedIds.has(p.id) && !p.alreadyLead);
    if (targets.length === 0) {
      flash("error", "Select unsaved businesses first");
      return;
    }
    setBulkSaving(true);
    try {
      const res = await fetch("/api/discovery/save-bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: targets.map((p) => ({
            id: p.id,
            source: p.source,
            name: p.name,
            category: p.categoryLabel,
            city: p.city,
            address: p.address,
            phone: p.phone,
            email: p.email,
            website: p.website,
            osmId: p.osmId,
            googlePlaceId: p.googlePlaceId,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Bulk save failed"));
      const map = new Map<string, string>();
      for (const r of data.results ?? []) {
        if (r.leadId) map.set(r.id, r.leadId);
      }
      markSavedInState(map);
      setCheckedIds(new Set());
      flash("ok", `Saved ${data.created ?? 0} new leads (${data.duplicates ?? 0} already in CRM)`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Bulk save failed");
    } finally {
      setBulkSaving(false);
    }
  };

  const saveAsDailySearch = async () => {
    const firstQuery = customQuery.trim() || INDUSTRIES.find((i) => i.slug === selectedCategories[0])?.defaultQuery || "gym";
    const loc = locality.trim() ? `${locality.trim()}, ${city.trim()}` : city.trim();
    try {
      const res = await fetch("/api/discovery/searches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: firstQuery,
          city: loc,
          source: source === "google" && mapsConfigured ? "google" : "osm",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not save daily search"));
      flash("ok", `Saved "${firstQuery} in ${loc}" to Daily Discovery`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not save daily search");
    }
  };

  const handleExportCsv = () => {
    const items = checkedIds.size > 0 ? visiblePlaces.filter((p) => checkedIds.has(p.id)) : visiblePlaces;
    if (items.length === 0) return;
    downloadProspectsCsv(`agencyos-prospects-${city.toLowerCase().replace(/\s+/g, "-")}.csv`, items);
    flash("ok", `Exported ${items.length} businesses to CSV`);
  };

  const copyPhone = (phone: string) => {
    navigator.clipboard?.writeText(phone).then(() => flash("ok", `Copied ${phone}`)).catch(() => undefined);
  };

  const toggleAllChecked = () => {
    const unsaved = visiblePlaces.filter((p) => !p.alreadyLead);
    if (unsaved.length === 0) return;
    if (checkedIds.size === unsaved.length) setCheckedIds(new Set());
    else setCheckedIds(new Set(unsaved.map((p) => p.id)));
  };

  return (
    <div className="p-4 lg:p-6 max-w-[1600px] mx-auto space-y-4">
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#101413]">Lead Discovery & GeoProspecting</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Discover real businesses on an interactive map via OpenStreetMap (free) or Google Places, inspect digital opportunities, and save qualified leads to CRM.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFiltersOpen((v) => !v)}
            className={secondaryButton}
          >
            <SlidersHorizontal size={13} /> {filtersOpen ? "Hide filters" : "Show filters"}
          </button>
          <div className="inline-flex rounded-xl border border-gray-200 bg-white p-0.5 text-xs">
            {(
              [
                { id: "split", label: "Split", icon: Layers },
                { id: "map", label: "Map", icon: MapIcon },
                { id: "directory", label: "Directory", icon: Filter },
              ] as const
            ).map((v) => {
              const Icon = v.icon;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setViewMode(v.id)}
                  className={`px-2.5 py-1.5 rounded-lg font-semibold inline-flex items-center gap-1 transition-colors ${
                    viewMode === v.id ? "bg-[#151B1A] text-white" : "text-gray-600 hover:text-black"
                  }`}
                >
                  <Icon size={12} /> {v.label}
                </button>
              );
            })}
          </div>
          <Link href="/lead-discovery" className={secondaryButton}>
            <Layers size={13} /> Category Directory
          </Link>
          <Link href="/discovery" className={secondaryButton}>
            <Radar size={13} /> Daily Automation
          </Link>
        </div>
      </header>

      {/* Main 3-Panel GeoProspecting Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT PANEL: Filters */}
        {filtersOpen && (
          <aside className="lg:col-span-3 bg-white rounded-2xl border border-gray-200 p-4 space-y-4">
            <form onSubmit={runSearch} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="geo-country" className={labelClass}>Country</label>
                  <input id="geo-country" className={inputClass} value={country} onChange={(e) => setCountry(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="geo-state" className={labelClass}>State</label>
                  <input id="geo-state" className={inputClass} value={stateName} onChange={(e) => setStateName(e.target.value)} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="geo-city" className={labelClass}>City *</label>
                  <input id="geo-city" required className={inputClass} placeholder="e.g. Indore" value={city} onChange={(e) => setCity(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="geo-locality" className={labelClass}>Locality</label>
                  <input id="geo-locality" className={inputClass} placeholder="e.g. Vijay Nagar" value={locality} onChange={(e) => setLocality(e.target.value)} />
                </div>
              </div>

              <div>
                <span className={labelClass}>Industries (multi-select)</span>
                <div className="flex flex-wrap gap-1.5 mt-1">
                  {INDUSTRIES.map((ind) => {
                    const active = selectedCategories.includes(ind.slug);
                    return (
                      <button
                        key={ind.slug}
                        type="button"
                        onClick={() => toggleCategory(ind.slug)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                          active
                            ? "bg-[#151B1A] text-white border-[#151B1A]"
                            : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100"
                        }`}
                      >
                        {ind.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label htmlFor="geo-custom" className={labelClass}>Custom category / query</label>
                <input
                  id="geo-custom"
                  className={inputClass}
                  placeholder="e.g. CrossFit, Dental clinic, Bakery"
                  value={customQuery}
                  onChange={(e) => setCustomQuery(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="geo-keywords" className={labelClass}>Keyword filter</label>
                <input id="geo-keywords" className={inputClass} placeholder="Optional name filter" value={keywords} onChange={(e) => setKeywords(e.target.value)} />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">Build the next prospect batch</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="geo-radius" className={labelClass}>Coverage radius</label>
                  <select id="geo-radius" className={inputClass} value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))}>
                    {[5, 10, 15, 25, 50].map((r) => (
                      <option key={r} value={r}>{r} km</option>
                    ))}
                  </select>
                </div>
                <div>
                  <span className={labelClass}>Target batch size</span>
                  <div className="grid grid-cols-3 gap-1 mt-0.5" role="radiogroup" aria-label="Target batch size">
                    {([25, 50, 100] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        role="radio"
                        aria-checked={limit === n}
                        onClick={() => setLimit(n)}
                        className={`h-9 rounded-lg text-xs font-bold border transition-colors ${
                          limit === n
                            ? "bg-[#151B1A] text-white border-[#151B1A]"
                            : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label htmlFor="geo-source" className={labelClass}>Discovery provider</label>
                <select id="geo-source" className={inputClass} value={source} onChange={(e) => setSource(e.target.value as DiscoveryProviderMode)}>
                  <option value="hybrid">Hybrid (OSM Tags + Google + Live Audit)</option>
                  <option value="osm">OpenStreetMap only (free, no billing)</option>
                  <option value="auto">Auto ({mapsConfigured ? "Google first, OSM fallback" : "OpenStreetMap free"})</option>
                  <option value="google" disabled={!mapsConfigured}>
                    Google Places API {mapsConfigured ? "(requires billing)" : "(no key set)"}
                  </option>
                </select>
              </div>

              <div className="rounded-xl border border-gray-200 bg-gray-50 p-2.5 space-y-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-[#101413] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={excludeChains}
                    onChange={(e) => setExcludeChains(e.target.checked)}
                    className="rounded border-gray-300 text-[#0da66c]"
                  />
                  Exclude big chains & franchises (SMB focus)
                </label>
                {excludeChains && (
                  <div>
                    <label htmlFor="geo-exclude-brands" className="block text-[10px] font-semibold text-gray-500 mb-1">
                      Excluded brands (plus banks, malls, corporate chains)
                    </label>
                    <input
                      id="geo-exclude-brands"
                      className={inputClass}
                      value={excludedBrandsInput}
                      onChange={(e) => setExcludedBrandsInput(e.target.value)}
                      placeholder="Cashify, Tanishq, Pizza Hut..."
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2 pt-1">
                <button type="submit" disabled={searching} className={`${primaryButton} w-full justify-center`}>
                  {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                  {searching ? "Building prospect list..." : "Build prospect list →"}
                </button>
                <button type="button" onClick={saveAsDailySearch} className={`${secondaryButton} w-full justify-center`}>
                  <Bookmark size={13} /> Save as daily search
                </button>
              </div>
            </form>
          </aside>
        )}

        {/* CENTER + RIGHT PANELS */}
        <div className={`${filtersOpen ? "lg:col-span-9" : "lg:col-span-12"} grid grid-cols-1 xl:grid-cols-12 gap-4 items-start`}>
          {/* CENTER: INTERACTIVE MAP */}
          {viewMode !== "directory" && (
            <div className={viewMode === "map" ? "xl:col-span-12" : "xl:col-span-7"}>
              <LiveInteractiveMap
                theme="dark"
                preferOsm={source !== "google" && !result?.capabilities?.google}
                businesses={mapPins}
                selectedBusiness={selectedPin}
                city={locality ? `${locality}, ${city}` : city}
                mapMode={mapMode}
                onMapModeChange={setMapMode}
                searchInArea={searchInArea}
                onToggleSearchInArea={() => setSearchInArea((v) => !v)}
                onSelectBusiness={(id) => setSelectedId(id)}
                onClearSelection={() => setSelectedId(null)}
                onDrawAreaClick={() => flash("ok", "Use Locality + Radius filters on the left to target a specific area")}
                onSearchHere={() => runSearch()}
                onAddLead={(pin) => saveOneToCrm(pin)}
                onViewDetails={(pin) => {
                  const full = result?.places.find((p) => p.id === pin.id);
                  if (full) {
                    setAutoInspectWebsite(false);
                    setDetailBusiness(full);
                  }
                }}
                addingLeadId={savingId}
              />
            </div>
          )}

          {/* RIGHT: CATEGORY-WISE BUSINESS DIRECTORY */}
          {viewMode !== "map" && (
            <section
              aria-label="Discovered businesses"
              className={`${viewMode === "directory" ? "xl:col-span-12" : "xl:col-span-5"} bg-[#11171A] text-white rounded-2xl border border-[#223038] flex flex-col h-[690px] overflow-hidden`}
            >
              {/* Directory Header */}
              <div className="p-3.5 border-b border-[#223038] space-y-2.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold">
                      {result ? `${visiblePlaces.length} Places` : "Business Directory"}
                    </h2>
                    <p className="text-[11px] text-gray-400">
                      {result ? `${result.providerLabel} · ${result.attribution}` : "Run a search to populate live businesses"}
                    </p>
                  </div>
                  {visiblePlaces.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Download size={12} /> CSV
                      </button>
                      <button
                        type="button"
                        onClick={saveSelectedBulk}
                        disabled={bulkSaving || checkedIds.size === 0}
                        className="px-2.5 py-1 rounded-lg bg-[#0da66c] hover:bg-[#0b8f5d] disabled:opacity-40 text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Plus size={12} /> {bulkSaving ? "Saving..." : `Save (${checkedIds.size})`}
                      </button>
                    </div>
                  )}
                </div>

                {/* Hybrid Pipeline Telemetry & Category Tabs */}
                {result?.capabilities && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className={`px-2 py-0.5 rounded-full border ${result.capabilities.osm ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" : "bg-white/5 text-gray-400 border-white/10"}`}>
                      OSM Tags: {result.capabilities.osmCount}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border ${result.capabilities.google ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" : "bg-amber-500/10 text-amber-300 border-amber-500/30"}`}>
                      Google Places: {result.capabilities.google ? result.capabilities.googleCount : "Billing off"}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border ${result.capabilities.aiReady ? "bg-sky-500/15 text-sky-300 border-sky-500/30" : "bg-white/5 text-gray-300 border-white/10"}`}>
                      {result.capabilities.aiReady ? "Live AI Pitch Ready" : "Rule Scoring Active"}
                    </span>
                    {typeof result.excludedChainsCount === "number" && result.excludedChainsCount > 0 && (
                      <span
                        className="px-2 py-0.5 rounded-full border bg-violet-500/15 text-violet-200 border-violet-500/30"
                        title={result.excludedChainSample?.join(", ")}
                      >
                        Filtered {result.excludedChainsCount} chains
                      </span>
                    )}
                  </div>
                )}

                {result && result.places.length > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setActiveCategoryTab("all")}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold shrink-0 ${
                          activeCategoryTab === "all" ? "bg-[#0da66c] text-white" : "bg-white/5 text-gray-300 hover:bg-white/10"
                        }`}
                      >
                        All ({result.places.length})
                      </button>
                      {result.categories.map((cat) => (
                        <button
                          key={cat.slug}
                          type="button"
                          onClick={() => setActiveCategoryTab(cat.slug)}
                          className={`px-2 py-1 rounded-md text-[11px] font-semibold shrink-0 ${
                            activeCategoryTab === cat.slug ? "bg-[#0da66c] text-white" : "bg-white/5 text-gray-300 hover:bg-white/10"
                          }`}
                        >
                          {cat.label} ({cat.count})
                        </button>
                      ))}
                    </div>
                    <button type="button" onClick={toggleAllChecked} className="text-[11px] text-emerald-400 hover:underline shrink-0">
                      Select all
                    </button>
                  </div>
                )}
              </div>

              {/* Error or Results List */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                {result?.fallbackNotice && (
                  <div role="status" className="p-2.5 rounded-xl bg-amber-950/60 border border-amber-700/60 text-amber-200 text-[11px]">
                    {result.fallbackNotice}
                  </div>
                )}
                {error && (
                  <div role="alert" className="p-3 rounded-xl bg-red-950/60 border border-red-700/60 text-red-200 text-xs flex items-center gap-2">
                    <AlertCircle size={15} className="shrink-0" /> {error}
                  </div>
                )}

                {!result && !error && (
                  <div className="bg-white rounded-xl text-[#101413]">
                    <EmptyState
                      icon={<MapPin size={18} />}
                      title="Search to explore businesses"
                      body="Pick a city (e.g. Indore) and one or more industries, then click Search businesses. Free OpenStreetMap works without any billing key."
                    />
                  </div>
                )}

                {result && visiblePlaces.length === 0 && (
                  <div className="bg-white rounded-xl text-[#101413]">
                    <EmptyState
                      icon={<Search size={18} />}
                      title="No matching businesses found"
                      body="Try clearing the locality/keyword filter or choosing a broader city name."
                    />
                  </div>
                )}

                {visiblePlaces.map((biz) => {
                  const isSelected = biz.id === selectedId;
                  const topService = biz.serviceRecommendations[0];
                  return (
                    <article
                      key={biz.id}
                      onClick={() => setSelectedId(biz.id)}
                      className={`rounded-xl border p-3 cursor-pointer transition-all space-y-2 ${
                        isSelected
                          ? "bg-[#172328] border-[#0da66c] shadow-lg"
                          : "bg-[#151D21] border-[#223038] hover:border-[#344854]"
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {!biz.alreadyLead && (
                          <input
                            type="checkbox"
                            aria-label={`Select ${biz.name}`}
                            checked={checkedIds.has(biz.id)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              setCheckedIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(biz.id);
                                else next.delete(biz.id);
                                return next;
                              });
                            }}
                            className="mt-1 rounded border-gray-600 bg-transparent text-[#0da66c]"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-xs font-bold text-white truncate">{biz.name}</h3>
                            <div className="flex items-center gap-1 shrink-0">
                              {biz.icp?.conversionTier === "High-Convert SMB" && (
                                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-400/20 text-emerald-200 border border-emerald-400/30">
                                  SMB Fit
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                {biz.icp?.conversionFitScore ?? biz.qualification.score}/100
                              </span>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-400 mt-0.5">
                            <span>{biz.typeLabel ?? biz.categoryLabel}</span>
                            {biz.openingHours && <span className="text-emerald-400">· {biz.openingHours}</span>}
                            {biz.rating !== null && (
                              <span className="inline-flex items-center gap-0.5 text-amber-300 font-semibold">
                                <Star size={11} className="fill-amber-300" /> {biz.rating.toFixed(1)}
                                {biz.reviewCount !== null && <span className="text-gray-400 font-normal">({biz.reviewCount})</span>}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <p className="text-[11px] text-gray-300 line-clamp-1">
                        {biz.address ?? `${biz.city} (street address unavailable)`}
                      </p>

                      {/* Opportunity Pitch Summary */}
                      <p className="text-[11px] text-emerald-200/90 flex items-start gap-1.5 bg-[#0E1518] rounded-lg px-2.5 py-1.5 border border-[#1E2B32]">
                        <Sparkles size={12} className="text-[#0da66c] shrink-0 mt-0.5" />
                        <span>
                          {biz.website ? "Evaluate" : "Pitch"}{" "}
                          <strong className="text-white">{topService?.name ?? "digital presence"}</strong>
                          {!biz.website ? " — no website listed." : " — audit website conversion."}
                        </span>
                      </p>

                      {/* Contact & Actions Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2.5 text-gray-400">
                          {biz.phone ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                copyPhone(biz.phone!);
                              }}
                              className="inline-flex items-center gap-1 hover:text-white"
                              title="Copy phone"
                            >
                              <Phone size={11} /> {biz.phone} <Copy size={10} />
                            </button>
                          ) : (
                            <span className="text-gray-500">Phone unavailable</span>
                          )}
                          {biz.website ? (
                            <a
                              href={biz.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
                            >
                              <Globe size={11} /> Website
                            </a>
                          ) : (
                            <span className="text-amber-400/90">No website</span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => {
                              setAutoInspectWebsite(false);
                              setDetailBusiness(biz);
                            }}
                            className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white font-semibold"
                          >
                            Details
                          </button>
                          {biz.website && (
                            <button
                              type="button"
                              onClick={() => {
                                setAutoInspectWebsite(true);
                                setDetailBusiness(biz);
                              }}
                              className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-white font-semibold inline-flex items-center gap-1"
                            >
                              <ShieldCheck size={11} /> Inspect Site
                            </button>
                          )}
                          {biz.alreadyLead ? (
                            <Link
                              href={biz.leadId ? `/leads/${biz.leadId}` : "/leads"}
                              className="px-2 py-1 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-semibold inline-flex items-center gap-1"
                            >
                              <CheckCircle2 size={11} /> CRM <ExternalLink size={10} />
                            </Link>
                          ) : (
                            <button
                              type="button"
                              onClick={() => saveOneToCrm(biz)}
                              disabled={savingId === biz.id}
                              className="px-2 py-1 rounded-md bg-[#0da66c] hover:bg-[#0b8f5d] text-white font-semibold inline-flex items-center gap-1"
                            >
                              <Plus size={11} /> {savingId === biz.id ? "..." : "Save"}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>

      <BusinessDetailModal
        business={detailBusiness}
        autoInspectWebsite={autoInspectWebsite}
        onClose={() => {
          setDetailBusiness(null);
          setAutoInspectWebsite(false);
        }}
        onSaveToCrm={(b) => saveOneToCrm(b)}
        onCopyPhone={copyPhone}
        saving={savingId === detailBusiness?.id}
      />
      {notice}
    </div>
  );
}

export default function MapExplorerPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-gray-500">Loading GeoProspecting workspace...</div>}>
      <MapExplorerInner />
    </Suspense>
  );
}
