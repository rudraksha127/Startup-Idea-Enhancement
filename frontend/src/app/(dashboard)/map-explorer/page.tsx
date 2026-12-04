"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, ExternalLink, Globe, KeyRound, Loader2, MapPin, Phone, Plus, Search, Star } from "lucide-react";
import { bodyError, inputClass, labelClass, primaryButton, secondaryButton } from "@/features/business/model";
import { EmptyState, useNotice } from "@/features/business/ui";

interface Place {
  placeId: string;
  name: string;
  typeLabel: string | null;
  address: string | null;
  rating: number | null;
  reviewCount: number | null;
  phone: string | null;
  website: string | null;
  googleMapsUrl: string | null;
  businessStatus: string | null;
  alreadyLead: boolean;
  leadId: string | null;
}

interface MapsStatus {
  configured: boolean;
  message: string;
}

const SUGGESTIONS = ["Dentist", "Physiotherapy clinic", "Gym", "Salon", "Restaurant", "CA firm", "Coaching institute", "Interior designer"];

/** The city is the last part of Google's address before the postcode/state, when it can be told apart. */
function cityFrom(address: string | null, fallback: string): string {
  const parts = (address ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const candidate = parts.length >= 3 ? parts[parts.length - 3] : "";
  return candidate && !/\d/.test(candidate) ? candidate : fallback;
}

export default function MapExplorerPage() {
  const { flash, view: notice } = useNotice();
  const [status, setStatus] = useState<MapsStatus | null>(null);
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [nextPage, setNextPage] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [lastSearch, setLastSearch] = useState<{ query: string; city: string } | null>(null);

  useEffect(() => {
    fetch("/api/maps/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setStatus({ configured: Boolean(d.configured), message: d.message }))
      .catch(() => undefined);
  }, []);

  const search = useCallback(async (q: string, c: string, pageToken?: string) => {
    setSearching(true);
    setError(null);
    try {
      const res = await fetch("/api/maps/places", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q, city: c, ...(pageToken ? { pageToken } : {}) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Search failed"));
      setPlaces((prev) => (pageToken && prev ? [...prev, ...data.places] : data.places));
      setNextPage(data.nextPageToken ?? null);
      setLastSearch({ query: q, city: c });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed");
      if (!pageToken) setPlaces(null);
    } finally {
      setSearching(false);
    }
  }, []);

  const addLead = async (p: Place) => {
    setAdding(p.placeId);
    try {
      // Only the place ID, which Google allows to be stored, plus the name, type and city.
      // Contact details are not copied from Google (Maps Platform terms §3.2.3): check and add them on the lead.
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          businessName: p.name,
          ...(p.typeLabel ? { category: p.typeLabel } : {}),
          city: cityFrom(p.address, lastSearch?.city ?? ""),
          googlePlaceId: p.placeId,
          source: "Google Places",
          sourceAttribution: `Google Maps search: ${lastSearch?.query ?? ""} in ${lastSearch?.city ?? ""}`.slice(0, 500),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.duplicateOf) {
        setPlaces((list) => list?.map((x) => (x.placeId === p.placeId ? { ...x, alreadyLead: true, leadId: data.duplicateOf } : x)) ?? null);
        flash("ok", "Already one of your leads");
        return;
      }
      if (!res.ok) throw new Error(bodyError(data, "Could not add the lead"));
      setPlaces((list) => list?.map((x) => (x.placeId === p.placeId ? { ...x, alreadyLead: true, leadId: data.lead.leadId } : x)) ?? null);
      flash("ok", `${p.name} added to leads`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not add the lead");
    } finally {
      setAdding(null);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    search(query.trim(), city.trim());
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <header>
        <h1 className="font-serif text-2xl font-bold text-[#101413]">Find businesses</h1>
        <p className="text-xs text-gray-500 mt-1 max-w-2xl">
          Search Google Maps for local businesses and add the promising ones to your leads. Results come live from the Google Places API; nothing here
          is sample data.
        </p>
      </header>

      {status && !status.configured && (
        <section aria-label="Setup needed" className="p-4 rounded-2xl border border-amber-200 bg-amber-50 text-amber-900 text-xs flex gap-3">
          <KeyRound size={16} className="shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Business search is off: no Google Places API key.</p>
            <p className="mt-1">
              Create a key with “Places API (New)” enabled in Google Cloud, set it as <code className="font-mono">GOOGLE_MAPS_SERVER_KEY</code> in the API server’s
              environment, and restart it. Google bills searches to that key (there is a monthly free allowance). Until then you can still{" "}
              <Link href="/leads" className="underline font-semibold">
                add leads by hand or import a CSV
              </Link>
              .
            </p>
          </div>
        </section>
      )}

      <form onSubmit={submit} className="bg-white rounded-2xl border border-gray-200 p-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] items-end">
        <div>
          <label htmlFor="q" className={labelClass}>
            Type of business
          </label>
          <input id="q" list="q-suggestions" required minLength={2} maxLength={120} className={inputClass} placeholder="e.g. Dentist" value={query} onChange={(e) => setQuery(e.target.value)} />
          <datalist id="q-suggestions">
            {SUGGESTIONS.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </div>
        <div>
          <label htmlFor="city" className={labelClass}>
            City or area
          </label>
          <input id="city" required minLength={2} maxLength={120} className={inputClass} placeholder="e.g. Vijay Nagar, Indore" value={city} onChange={(e) => setCity(e.target.value)} />
        </div>
        <button type="submit" className={`${primaryButton} h-9`} disabled={searching || status?.configured === false}>
          {searching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Search
        </button>
      </form>

      {error && (
        <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle size={15} /> {error}
        </p>
      )}

      {places === null ? (
        !error && (
          <section aria-label="Results" className="bg-white rounded-2xl border border-gray-200">
            <EmptyState icon={<MapPin size={18} />} title="Search to see businesses" body="Try a business type and a city, for example “Physiotherapy clinic” in “Bhopal”." />
          </section>
        )
      ) : places.length === 0 ? (
        <section aria-label="Results" className="bg-white rounded-2xl border border-gray-200">
          <EmptyState icon={<Search size={18} />} title="Google found nothing" body="Try a broader business type or a bigger area." />
        </section>
      ) : (
        <section aria-label="Results" className="space-y-3">
          <p className="text-[11px] text-gray-500">
            {places.length} result{places.length === 1 ? "" : "s"} for “{lastSearch?.query}” in {lastSearch?.city}. Results from Google Maps.
          </p>
          <ul className="grid gap-3 md:grid-cols-2">
            {places.map((p) => (
              <li key={p.placeId} className="bg-white rounded-2xl border border-gray-200 p-4 flex flex-col gap-2">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-bold text-[#101413]">{p.name}</h2>
                    <p className="text-[11px] text-gray-500">{[p.typeLabel, p.address].filter(Boolean).join(" · ") || "No details from Google"}</p>
                  </div>
                  {p.rating !== null && (
                    <span className="text-xs font-semibold text-[#101413] flex items-center gap-1 shrink-0" title="Google rating">
                      <Star size={12} className="text-amber-500 fill-amber-500" /> {p.rating.toFixed(1)}
                      {p.reviewCount !== null && <span className="font-normal text-gray-500">({p.reviewCount})</span>}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-gray-600">
                  <span className="flex items-center gap-1">
                    <Globe size={12} />{" "}
                    {p.website ? (
                      <a href={p.website} target="_blank" rel="noopener noreferrer" className="underline break-all">
                        {p.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
                      </a>
                    ) : (
                      <span className="font-semibold text-amber-700">No website listed</span>
                    )}
                  </span>
                  {p.phone && (
                    <span className="flex items-center gap-1">
                      <Phone size={12} /> {p.phone}
                    </span>
                  )}
                  {p.businessStatus && p.businessStatus !== "OPERATIONAL" && <span className="font-semibold text-red-700">{p.businessStatus.replace(/_/g, " ").toLowerCase()}</span>}
                </div>
                <div className="flex flex-wrap gap-2 mt-auto pt-1">
                  {p.alreadyLead ? (
                    <Link href={p.leadId ? `/leads/${p.leadId}` : "/leads"} className={secondaryButton}>
                      <CheckCircle2 size={13} className="text-emerald-600" /> In your leads
                    </Link>
                  ) : (
                    <button className={primaryButton} onClick={() => addLead(p)} disabled={adding !== null}>
                      {adding === p.placeId ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Add as lead
                    </button>
                  )}
                  {p.googleMapsUrl && (
                    <a href={p.googleMapsUrl} target="_blank" rel="noopener noreferrer" className={secondaryButton}>
                      <ExternalLink size={13} /> Google Maps
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {nextPage && lastSearch && (
            <div className="text-center">
              <button className={secondaryButton} disabled={searching} onClick={() => search(lastSearch.query, lastSearch.city, nextPage)}>
                {searching && <Loader2 size={13} className="animate-spin" />} More results
              </button>
            </div>
          )}
          <p className="text-[11px] text-gray-400">
            Adding a lead keeps Google’s place ID with the name, type and city. Google’s terms don’t allow copying its phone numbers and websites into your
            records, so check them on the listing and add them to the lead yourself.
          </p>
        </section>
      )}

      {notice}
    </div>
  );
}
