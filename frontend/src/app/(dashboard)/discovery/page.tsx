"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Pause, Play, Plus, Radar, Rocket, Target, Trash2 } from "lucide-react";
import { INDUSTRIES } from "@/features/discovery/catalog";
import { bodyError, formatDate, inputClass, labelClass, primaryButton, secondaryButton } from "@/features/business/model";
import { EmptyState, useNotice } from "@/features/business/ui";
import { useCurrentUser } from "@/lib/hooks/use-current-user";

interface SavedSearch {
  searchId: string;
  query: string;
  city: string;
  source: "osm" | "google";
  active: boolean;
  lastRunAt?: string;
}

const SOURCE_LABEL: Record<SavedSearch["source"], string> = { osm: "OpenStreetMap (free)", google: "Google Places (billed)" };

interface Run {
  runId: string;
  query: string;
  city: string;
  runDate: string;
  trigger: "schedule" | "manual";
  status: "running" | "completed" | "failed" | "skipped";
  found: number;
  newLeads: number;
  duplicates: number;
  audited: number;
  noWebsite: number;
  withContacts: number;
  error?: string;
  startedAt: string;
}

const STATUS_TONE: Record<Run["status"], string> = {
  completed: "bg-emerald-50 text-emerald-800 border-emerald-200",
  running: "bg-blue-50 text-blue-800 border-blue-200",
  failed: "bg-red-50 text-red-800 border-red-200",
  skipped: "bg-amber-50 text-amber-800 border-amber-200",
};

interface DailyTargetDto {
  runDate: string;
  targetClosingsPerDay: number;
  assumptionsNote: string;
  benchmarks: {
    discoveredSmbsDaily: number;
    contactableSmbsDaily: number;
    outreachDaily: number;
    activeDealsNeeded: number;
  };
  actualToday: {
    discoveredToday: number;
    contactableToday: number;
    withEmailToday: number;
    outreachQueuedToday: number;
    outreachPendingApproval: number;
    outreachApprovedToday: number;
    outreachSentToday: number;
    positiveRepliesToday: number;
    activeClosingDeals: number;
    wonToday: number;
  };
  pacingPct: number;
  nextActions: string[];
}

interface CampaignRunDto {
  citiesProcessed: string[];
  rawDiscovered: number;
  excludedChainsSkipped: number;
  excludedChainSample: string[];
  leadsSaved: number;
  duplicatesSkipped: number;
  websitesAudited: number;
  contactsExtracted: number;
  outreachQueued: number;
  outreachSkippedOptOut: number;
}

const isManager = (role?: string) => ["owner", "founder", "admin"].includes((role ?? "").trim().toLowerCase());

export default function DiscoveryPage() {
  const user = useCurrentUser();
  const canManage = isManager(user?.role);
  const { flash, view: notice } = useNotice();
  const [searches, setSearches] = useState<SavedSearch[] | null>(null);
  const [daily, setDaily] = useState(3);
  const [placesConfigured, setPlacesConfigured] = useState(true);
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [source, setSource] = useState<SavedSearch["source"]>("osm");
  const [busy, setBusy] = useState<string | null>(null);

  // Autonomous SMB Campaign & Daily 10-15 Closing Target state
  const [targetClosings, setTargetClosings] = useState(15);
  const [campaignCities, setCampaignCities] = useState("Indore, Bhopal");
  const [campaignCategories, setCampaignCategories] = useState<string[]>(["food", "healthcare", "gyms", "beauty", "real-estate"]);
  const [excludeChains, setExcludeChains] = useState(true);
  const [excludedBrands, setExcludedBrands] = useState("Cashify, Tanishq, CaratLane, Pizza Hut, Domino's, KFC, Starbucks, Croma, Reliance");
  const [targetStatus, setTargetStatus] = useState<DailyTargetDto | null>(null);
  const [lastCampaign, setLastCampaign] = useState<CampaignRunDto | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, r, t] = await Promise.all([
        fetch("/api/discovery/searches", { cache: "no-store" }),
        fetch("/api/discovery/runs", { cache: "no-store" }),
        fetch(`/api/discovery/daily-target?target=${targetClosings}`, { cache: "no-store" }),
      ]);
      const sd = await s.json().catch(() => ({}));
      const rd = await r.json().catch(() => ({}));
      const td = await t.json().catch(() => ({}));
      if (!s.ok) throw new Error(bodyError(sd, "Could not load saved searches"));
      if (!r.ok) throw new Error(bodyError(rd, "Could not load runs"));
      setSearches(sd.searches ?? []);
      setDaily(sd.dailySearches ?? 3);
      setPlacesConfigured(Boolean(sd.placesConfigured));
      setRuns(rd.runs ?? []);
      if (t.ok && td.targetClosingsPerDay) setTargetStatus(td as DailyTargetDto);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load daily discovery");
    }
  }, [targetClosings]);

  const toggleCampaignCategory = (slug: string) => {
    setCampaignCategories((prev) => (prev.includes(slug) ? (prev.length > 1 ? prev.filter((x) => x !== slug) : prev) : [...prev, slug]));
  };

  const runAutonomousCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const cities = campaignCities
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (cities.length === 0) {
      flash("error", "Enter at least one city (e.g. Indore, Bhopal)");
      return;
    }
    setBusy("campaign");
    try {
      const res = await fetch("/api/discovery/autonomous-campaign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cities,
          categories: campaignCategories,
          excludeChains,
          excludedBrands: excludedBrands
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s.length >= 2),
          limitPerCity: 80,
          maxLeadsToSave: 60,
          autoEnrichWebsites: true,
          maxWebsitesToEnrich: 8,
          autoQueueOutreach: true,
          targetClosingsPerDay: targetClosings,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Autonomous campaign failed"));
      setLastCampaign(data as CampaignRunDto);
      if (data.targetStatus) setTargetStatus(data.targetStatus as DailyTargetDto);
      flash(
        "ok",
        `Saved ${data.leadsSaved ?? 0} SMB leads (skipped ${data.excludedChainsSkipped ?? 0} corporate chains), audited ${data.websitesAudited ?? 0} sites, queued ${data.outreachQueued ?? 0} cold outreach drafts.`
      );
      await load();
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Autonomous campaign failed");
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    load();
  }, [load]);

  const call = async (key: string, url: string, init: RequestInit, ok: string) => {
    setBusy(key);
    try {
      const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "That did not work"));
      flash("ok", ok);
      await load();
      return data;
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "That did not work");
      return null;
    } finally {
      setBusy(null);
    }
  };

  const addSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const data = await call("add", "/api/discovery/searches", { method: "POST", body: JSON.stringify({ query, city, source }) }, `Saved: ${query} in ${city}`);
    if (data) {
      setQuery("");
      setCity("");
    }
  };

  const runNow = async () => {
    setBusy("run");
    try {
      const res = await fetch("/api/discovery/run", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "The run failed"));
      const ran: Run[] = data.runs ?? [];
      if (ran.length === 0) flash("ok", "Nothing to run: today's searches have already run.");
      else {
        const created = ran.reduce((n, r) => n + r.newLeads, 0);
        const problems = ran.filter((r) => r.status !== "completed");
        flash(problems.length ? "error" : "ok", problems.length ? `${problems.length} search(es) did not run: ${problems[0].error ?? problems[0].status}` : `${created} new lead(s) added.`);
      }
      await load();
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "The run failed");
    } finally {
      setBusy(null);
    }
  };

  const activeCount = searches?.filter((s) => s.active).length ?? 0;
  const googleActive = searches?.some((s) => s.active && s.source === "google") ?? false;

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <header className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[16rem]">
          <h1 className="font-serif text-2xl font-bold text-[#101413]">Daily discovery</h1>
          <p className="text-xs text-gray-500 mt-1 max-w-2xl">
            Every morning (from 7:00 India time) AgencyOS runs your saved searches, adds the businesses that are not leads yet, checks their
            websites and scores them. Nobody is contacted. OpenStreetMap is free and its listed website, phone and email are kept; from Google
            only the place ID, name, type and city are kept.
          </p>
        </div>
        {canManage && (
          <button className={primaryButton} onClick={runNow} disabled={busy !== null || activeCount === 0}>
            {busy === "run" ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Run today&apos;s searches now
          </button>
        )}
      </header>

      {!placesConfigured && googleActive && (
        <p role="status" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          No Google Places key is set on the API server (GOOGLE_MAPS_SERVER_KEY), so Google searches are skipped. OpenStreetMap searches
          still run.
        </p>
      )}
      {error && <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">{error}</p>}
      {busy === "run" && <p className="text-[11px] text-gray-500">Running. Each website found is checked, so this can take a few minutes.</p>}

      {/* Autonomous SMB Marketing Agent & Daily 10-15 Closings Pacing */}
      <section aria-label="Autonomous marketing autopilot" className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#101413] flex items-center gap-2">
              <Rocket size={16} className="text-[#0da66c]" /> Autonomous SMB Growth Agent &amp; Daily Closing Pacing
            </h2>
            <p className="text-xs text-gray-500 mt-1 max-w-3xl">
              Discovers independent SMBs across multiple cities, skips corporate chains (Cashify, Tanishq, Domino&apos;s), extracts verified site
              emails &amp; WhatsApp numbers, audits websites, and queues suppression-checked cold outreach drafts for Founder approval.
            </p>
          </div>
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-gray-500 font-semibold">Daily target:</span>
            {[10, 12, 15].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setTargetClosings(n)}
                className={`px-2.5 py-1 rounded-lg font-bold border ${
                  targetClosings === n ? "bg-[#151B1A] text-white border-[#151B1A]" : "bg-gray-50 text-gray-700 border-gray-200"
                }`}
              >
                {n}/day
              </button>
            ))}
          </div>
        </div>

        {targetStatus && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                <p className="text-[11px] font-semibold text-gray-500 flex items-center gap-1">
                  <Target size={12} className="text-[#0da66c]" /> Closings Won Today
                </p>
                <p className="text-xl font-bold text-[#101413] mt-1">
                  {targetStatus.actualToday.wonToday} <span className="text-xs font-normal text-gray-500">/ {targetStatus.targetClosingsPerDay}</span>
                </p>
              </div>
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                <p className="text-[11px] font-semibold text-gray-500">Active Deals in Closing</p>
                <p className="text-xl font-bold text-[#101413] mt-1">
                  {targetStatus.actualToday.activeClosingDeals}{" "}
                  <span className="text-xs font-normal text-gray-500">/ {targetStatus.benchmarks.activeDealsNeeded} needed</span>
                </p>
              </div>
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                <p className="text-[11px] font-semibold text-gray-500">Contactable SMBs Today</p>
                <p className="text-xl font-bold text-[#101413] mt-1">
                  {targetStatus.actualToday.contactableToday}{" "}
                  <span className="text-xs font-normal text-gray-500">/ {targetStatus.benchmarks.contactableSmbsDaily}</span>
                </p>
                <p className="text-[10px] text-gray-500">{targetStatus.actualToday.withEmailToday} with email</p>
              </div>
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
                <p className="text-[11px] font-semibold text-gray-500">Cold Outreach Queue</p>
                <p className="text-xl font-bold text-[#101413] mt-1">
                  {targetStatus.actualToday.outreachQueuedToday}{" "}
                  <span className="text-xs font-normal text-gray-500">/ {targetStatus.benchmarks.outreachDaily}</span>
                </p>
                <p className="text-[10px] text-gray-500">
                  {targetStatus.actualToday.outreachPendingApproval} pending · {targetStatus.actualToday.outreachSentToday} sent
                </p>
              </div>
            </div>
            <p className="text-[11px] text-gray-500">{targetStatus.assumptionsNote}</p>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <ul className="space-y-1 text-emerald-950 list-disc pl-4">
                {targetStatus.nextActions.map((a, i) => (
                  <li key={i}>{a}</li>
                ))}
              </ul>
              <Link href="/outreach" className={secondaryButton}>
                Review &amp; Approve Cold Outreach ({targetStatus.actualToday.outreachPendingApproval})
              </Link>
            </div>
          </div>
        )}

        {canManage && (
          <form onSubmit={runAutonomousCampaign} className="space-y-3 pt-2 border-t border-gray-100">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="camp-cities" className={labelClass}>
                  Target cities (comma-separated to maximize SMB pool)
                </label>
                <input
                  id="camp-cities"
                  className={inputClass}
                  value={campaignCities}
                  onChange={(e) => setCampaignCities(e.target.value)}
                  placeholder="Indore, Bhopal, Jaipur, Pune"
                />
              </div>
              <div>
                <label htmlFor="camp-exclude" className={labelClass}>
                  Exclude corporate/franchise brands (Cashify, chains, banks)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="camp-exclude"
                    className={inputClass}
                    value={excludedBrands}
                    disabled={!excludeChains}
                    onChange={(e) => setExcludedBrands(e.target.value)}
                  />
                  <label className="text-[11px] font-semibold flex items-center gap-1 shrink-0">
                    <input type="checkbox" checked={excludeChains} onChange={(e) => setExcludeChains(e.target.checked)} /> Active
                  </label>
                </div>
              </div>
            </div>

            <div>
              <span className={labelClass}>High-converting SMB verticals</span>
              <div className="flex flex-wrap gap-1.5 mt-1">
                {INDUSTRIES.map((ind) => {
                  const active = campaignCategories.includes(ind.slug);
                  return (
                    <button
                      key={ind.slug}
                      type="button"
                      onClick={() => toggleCampaignCategory(ind.slug)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                        active ? "bg-[#151B1A] text-white border-[#151B1A]" : "bg-gray-50 text-gray-700 border-gray-200"
                      }`}
                    >
                      {ind.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={primaryButton} disabled={busy !== null}>
                {busy === "campaign" ? <Loader2 size={13} className="animate-spin" /> : <Rocket size={13} />}
                {busy === "campaign" ? "Running Autonomous SMB Hunt..." : "Run Autonomous Hunt & Queue Cold Outreach"}
              </button>
              {lastCampaign && (
                <span className="text-[11px] text-emerald-800 font-semibold flex items-center gap-1">
                  <CheckCircle2 size={13} /> Last run: {lastCampaign.leadsSaved} SMBs saved, {lastCampaign.excludedChainsSkipped} chains filtered,{" "}
                  {lastCampaign.websitesAudited} sites audited, {lastCampaign.outreachQueued} cold outreach drafts queued
                </span>
              )}
            </div>
          </form>
        )}
      </section>

      <section aria-label="Saved searches" className="bg-white rounded-2xl border border-gray-200 p-4 space-y-4">
        <div className="flex flex-wrap items-end gap-3 justify-between">
          <h2 className="text-sm font-bold text-[#101413]">Saved searches</h2>
          <label className="text-xs text-gray-600 flex items-center gap-2">
            Searches per day
            <select
              className={`${inputClass} w-20`}
              value={daily}
              disabled={!canManage || busy !== null}
              onChange={(e) => call("daily", "/api/discovery/settings", { method: "PUT", body: JSON.stringify({ dailySearches: Number(e.target.value) }) }, "Saved")}
            >
              {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-[11px] text-gray-500">
          Each search adds up to 20 new businesses. OpenStreetMap searches are free; a Google search is one billed request and uses one credit.
          With {daily} a day that is up to {daily * 20} businesses a day. Searches take turns, and each one continues where it stopped the
          following day. OpenStreetMap searches the whole city (the last part of &quot;City or area&quot;).
        </p>

        {canManage && (
          <form onSubmit={addSearch} className="grid gap-3 sm:grid-cols-[1fr_1fr_12rem_auto] items-end">
            <div>
              <label htmlFor="d-query" className={labelClass}>
                Type of business
              </label>
              <input id="d-query" className={inputClass} placeholder="e.g. dentist" value={query} onChange={(e) => setQuery(e.target.value)} required minLength={2} maxLength={120} />
            </div>
            <div>
              <label htmlFor="d-city" className={labelClass}>
                City or area
              </label>
              <input id="d-city" className={inputClass} placeholder="e.g. Vijay Nagar, Indore" value={city} onChange={(e) => setCity(e.target.value)} required minLength={2} maxLength={120} />
            </div>
            <div>
              <label htmlFor="d-source" className={labelClass}>
                Source
              </label>
              <select id="d-source" className={inputClass} value={source} onChange={(e) => setSource(e.target.value as SavedSearch["source"])}>
                <option value="osm">{SOURCE_LABEL.osm}</option>
                <option value="google">{SOURCE_LABEL.google}</option>
              </select>
            </div>
            <button className={primaryButton} disabled={busy !== null}>
              {busy === "add" ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Add search
            </button>
          </form>
        )}

        {searches && searches.length === 0 ? (
          <EmptyState icon={<Radar size={18} />} title="No saved searches yet" body="Add a type of business and a city. It will run every morning." />
        ) : (
          <ul className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
            {(searches ?? []).map((s) => (
              <li key={s.searchId} className="flex flex-wrap items-center gap-3 px-3 py-2 text-xs">
                <span className={`font-semibold ${s.active ? "text-[#101413]" : "text-gray-400 line-through"}`}>
                  {s.query} in {s.city}
                </span>
                <span className="px-2 py-0.5 rounded-full border border-gray-200 text-[10px] text-gray-600">{SOURCE_LABEL[s.source] ?? s.source}</span>
                <span className="text-gray-500 flex-1">{s.lastRunAt ? `last run ${formatDate(s.lastRunAt)}` : "not run yet"}</span>
                {canManage && (
                  <>
                    <button
                      className={secondaryButton}
                      disabled={busy !== null}
                      onClick={() => call(`t-${s.searchId}`, `/api/discovery/searches/${s.searchId}`, { method: "PATCH", body: JSON.stringify({ active: !s.active }) }, s.active ? "Paused" : "Resumed")}
                    >
                      {s.active ? <Pause size={12} /> : <Play size={12} />} {s.active ? "Pause" : "Resume"}
                    </button>
                    <button
                      className={secondaryButton}
                      disabled={busy !== null}
                      onClick={() => {
                        const next = s.source === "osm" ? "google" : "osm";
                        call(`s-${s.searchId}`, `/api/discovery/searches/${s.searchId}`, { method: "PATCH", body: JSON.stringify({ source: next }) }, `Now uses ${SOURCE_LABEL[next]}`);
                      }}
                    >
                      Use {s.source === "osm" ? "Google" : "OpenStreetMap"}
                    </button>
                    <button
                      className={secondaryButton}
                      aria-label={`Delete ${s.query} in ${s.city}`}
                      disabled={busy !== null}
                      onClick={() => {
                        if (window.confirm(`Delete the search "${s.query} in ${s.city}"? Leads it found are kept.`)) {
                          call(`d-${s.searchId}`, `/api/discovery/searches/${s.searchId}`, { method: "DELETE" }, "Deleted");
                        }
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label="Recent runs" className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-[#101413]">Recent runs</h2>
          <Link href="/leads?new=today" className="text-xs underline font-semibold text-[#101413]">
            See today&apos;s new leads
          </Link>
        </div>
        {runs.length === 0 ? (
          <p className="text-xs text-gray-500">No runs yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-gray-500 border-b border-gray-100">
                  <th className="py-2 pr-3 font-semibold">Day</th>
                  <th className="py-2 pr-3 font-semibold">Search</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold text-right">Found</th>
                  <th className="py-2 pr-3 font-semibold text-right">New leads</th>
                  <th className="py-2 pr-3 font-semibold text-right">Already leads</th>
                  <th className="py-2 pr-3 font-semibold text-right">No website</th>
                  <th className="py-2 pr-3 font-semibold text-right">Sites checked</th>
                  <th className="py-2 pr-3 font-semibold text-right">With contacts</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.runId} className="border-b border-gray-50 align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {r.runDate}
                      <span className="block text-[10px] text-gray-400">{r.trigger === "manual" ? "run by hand" : "scheduled"}</span>
                    </td>
                    <td className="py-2 pr-3">
                      {r.query} in {r.city}
                    </td>
                    <td className="py-2 pr-3">
                      <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-semibold ${STATUS_TONE[r.status]}`}>{r.status}</span>
                      {r.error && <span className="block text-[10px] text-gray-500 mt-0.5 max-w-[14rem]">{r.error}</span>}
                    </td>
                    <td className="py-2 pr-3 text-right">{r.found}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{r.newLeads}</td>
                    <td className="py-2 pr-3 text-right">{r.duplicates}</td>
                    <td className="py-2 pr-3 text-right">{r.noWebsite}</td>
                    <td className="py-2 pr-3 text-right">{r.audited}</td>
                    <td className="py-2 pr-3 text-right">{r.withContacts ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[10px] text-gray-400">
          Business data from OpenStreetMap is ©{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">
            OpenStreetMap contributors
          </a>
          , available under the Open Database License.
        </p>
      </section>
      {notice}
    </div>
  );
}
