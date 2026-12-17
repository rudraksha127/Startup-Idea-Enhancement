"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Copy, ExternalLink, Globe, Loader2, Mail, MapPin, Phone, Plus, ShieldCheck, Sparkles, Star } from "lucide-react";
import { Modal } from "@/features/business/ui";
import { bodyError, formatDate, money, primaryButton, secondaryButton } from "@/features/business/model";
import type { EnrichPreviewDto, ExploredBusinessDto } from "./catalog";

interface BusinessDetailModalProps {
  business: ExploredBusinessDto | null;
  autoInspectWebsite?: boolean;
  onClose: () => void;
  onSaveToCrm: (biz: ExploredBusinessDto) => void;
  onCopyPhone: (phone: string) => void;
  saving: boolean;
}

const PRIORITY_STYLE: Record<ExploredBusinessDto["qualification"]["priority"], string> = {
  "High Priority": "bg-emerald-50 text-emerald-800 border-emerald-200",
  "Medium Priority": "bg-sky-50 text-sky-800 border-sky-200",
  "Low Priority": "bg-amber-50 text-amber-800 border-amber-200",
  "Needs Review": "bg-gray-50 text-gray-700 border-gray-200",
};

export function BusinessDetailModal({
  business,
  autoInspectWebsite = false,
  onClose,
  onSaveToCrm,
  onCopyPhone,
  saving,
}: BusinessDetailModalProps) {
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [enrichment, setEnrichment] = useState<EnrichPreviewDto | null>(null);

  const runLiveWebsiteInspect = async (biz: ExploredBusinessDto) => {
    if (!biz.website) return;
    setInspecting(true);
    setInspectError(null);
    try {
      const res = await fetch("/api/discovery/enrich-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          website: biz.website,
          name: biz.name,
          category: biz.categoryLabel,
          city: biz.city,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Live website inspection failed"));
      setEnrichment(data as EnrichPreviewDto);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : "Live website inspection failed");
    } finally {
      setInspecting(false);
    }
  };

  useEffect(() => {
    setEnrichment(null);
    setInspectError(null);
    if (business && autoInspectWebsite && business.website) {
      void runLiveWebsiteInspect(business);
    }
  }, [business?.id, autoInspectWebsite]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!business) return null;
  const q = business.qualification;

  const breakdownRows = [
    { label: "Industry relevance", value: q.breakdown.industryRelevance, max: 20 },
    { label: "Service fit", value: q.breakdown.serviceFit, max: 25 },
    { label: "Digital opportunity", value: q.breakdown.digitalOpportunity, max: 20 },
    { label: "Info completeness", value: q.breakdown.infoCompleteness, max: 15 },
    { label: "Contact access", value: q.breakdown.contactAccessibility, max: 10 },
    { label: "Evidence confidence", value: q.breakdown.evidenceConfidence, max: 10 },
  ];

  return (
    <Modal title={business.name} open={Boolean(business)} onClose={onClose}>
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-100">
          <div>
            <p className="font-semibold text-gray-700">
              {business.categoryLabel}
              {business.typeLabel ? ` · ${business.typeLabel}` : ""}
            </p>
            <p className="text-[11px] text-gray-500">
              Source: {business.source} · Checked {formatDate(business.checkedAt)}
              {business.openingHours ? ` · Hours: ${business.openingHours}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className={`px-2.5 py-1 rounded-full border text-[11px] font-bold ${PRIORITY_STYLE[q.priority]}`}>
              {q.score}/100 · {q.priority}
            </span>
          </div>
        </div>

        {/* Contact & Location (honest unavailable states) */}
        <div className="grid sm:grid-cols-2 gap-2.5 bg-gray-50 rounded-xl p-3 border border-gray-100">
          <div className="flex items-start gap-2">
            <MapPin size={14} className="text-gray-400 shrink-0 mt-0.5" />
            <span>{business.address ?? `${business.city} (street address unavailable)`}</span>
          </div>
          <div className="flex items-center gap-2">
            <Phone size={14} className="text-gray-400 shrink-0" />
            {business.phone ? (
              <span className="flex items-center gap-1.5 font-medium">
                {business.phone}
                <button type="button" onClick={() => onCopyPhone(business.phone!)} className="text-gray-400 hover:text-gray-700" title="Copy phone">
                  <Copy size={12} />
                </button>
              </span>
            ) : (
              <span className="text-gray-400">Phone unavailable</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Mail size={14} className="text-gray-400 shrink-0" />
            <span>{business.email ?? <span className="text-gray-400">Email unavailable</span>}</span>
          </div>
          <div className="flex items-center gap-2">
            <Globe size={14} className="text-gray-400 shrink-0" />
            {business.website ? (
              <a href={business.website} target="_blank" rel="noopener noreferrer" className="underline text-[#0da66c] truncate">
                {business.website.replace(/^https?:\/\/(www\.)?/, "")}
              </a>
            ) : (
              <span className="text-amber-700 font-semibold">No website listed</span>
            )}
          </div>
          {business.rating !== null && (
            <div className="flex items-center gap-1.5 sm:col-span-2">
              <Star size={14} className="text-amber-500 fill-amber-500" />
              <span className="font-semibold">{business.rating.toFixed(1)}/5</span>
              {business.reviewCount !== null && <span className="text-gray-500">({business.reviewCount} reviews)</span>}
            </div>
          )}
        </div>

        {/* Live Website Audit & Contact Extractor */}
        {business.website && (enrichment || inspecting || inspectError) && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                <ShieldCheck size={13} className="text-[#0da66c]" /> Live Website & Contact Scan
              </p>
              {enrichment && (
                <span className="text-[10px] font-semibold text-emerald-800 bg-white px-2 py-0.5 rounded-full border border-emerald-200">
                  {enrichment.aiMetrics.provider}
                </span>
              )}
            </div>

            {inspecting && (
              <p className="flex items-center gap-2 text-[11px] text-gray-600">
                <Loader2 size={13} className="animate-spin text-[#0da66c]" /> Fetching live website HTML, contact links, and AI pitch...
              </p>
            )}
            {inspectError && <p className="text-[11px] text-red-700">{inspectError}</p>}

            {enrichment && (
              <>
                <div className="grid grid-cols-4 gap-1.5 text-center">
                  <div className="bg-white rounded-lg p-1.5 border border-emerald-100">
                    <p className="font-bold text-[#101413]">{enrichment.audit.overallScore}/100</p>
                    <p className="text-[10px] text-gray-500">Overall</p>
                  </div>
                  <div className="bg-white rounded-lg p-1.5 border border-emerald-100">
                    <p className="font-bold text-[#101413]">{enrichment.audit.performanceScore}</p>
                    <p className="text-[10px] text-gray-500">Speed</p>
                  </div>
                  <div className="bg-white rounded-lg p-1.5 border border-emerald-100">
                    <p className="font-bold text-[#101413]">{enrichment.audit.seoScore}</p>
                    <p className="text-[10px] text-gray-500">SEO</p>
                  </div>
                  <div className="bg-white rounded-lg p-1.5 border border-emerald-100">
                    <p className="font-bold text-[#101413]">{enrichment.audit.mobileScore}</p>
                    <p className="text-[10px] text-gray-500">Mobile</p>
                  </div>
                </div>

                <p className="text-[11px] text-gray-700">
                  <strong className="text-[#101413]">AI Pitch:</strong> {enrichment.aiPitch}
                </p>

                {enrichment.contacts.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {enrichment.contacts.map((c, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-emerald-200 text-[11px] text-[#101413]"
                      >
                        {c.kind === "email" ? <Mail size={10} /> : <Phone size={10} />}
                        {c.display}
                        {c.whatsapp ? " (WhatsApp)" : ""}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-[10px] text-gray-500">No direct email or phone links found on the homepage/contact page.</p>
                )}
              </>
            )}
          </div>
        )}

        {/* Explainable Score Breakdown */}
        <div>
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-2">Explainable Lead Score</h3>
          <div className="grid grid-cols-2 gap-2">
            {breakdownRows.map((row) => (
              <div key={row.label} className="bg-gray-50 rounded-lg p-2 border border-gray-100">
                <div className="flex justify-between text-[11px] mb-1">
                  <span className="text-gray-600">{row.label}</span>
                  <span className="font-bold">
                    {row.value}/{row.max}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-gray-200 overflow-hidden">
                  <div className="h-full bg-[#0da66c]" style={{ width: `${(row.value / row.max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Truthful Observations vs Hypotheses */}
        <div className="space-y-2">
          <div>
            <p className="text-[11px] font-bold text-emerald-800 mb-1 flex items-center gap-1">
              <CheckCircle2 size={12} /> Verified observations
            </p>
            <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-gray-700">
              {q.verifiedObservations.map((o, i) => (
                <li key={i}>{o}</li>
              ))}
            </ul>
          </div>
          {q.missingInfo.length > 0 && (
            <div>
              <p className="text-[11px] font-bold text-amber-800 mb-1 flex items-center gap-1">
                <AlertCircle size={12} /> Missing public information
              </p>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-gray-600">
                {q.missingInfo.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            </div>
          )}
          {q.aiHypotheses.length > 0 && (
            <div>
              <p className="text-[11px] font-bold text-sky-800 mb-1 flex items-center gap-1">
                <Sparkles size={12} /> Opportunity hypotheses (requires verification)
              </p>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-gray-700">
                {q.aiHypotheses.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Service Recommendations */}
        <div>
          <h3 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-2">Recommended AgencyOS Services</h3>
          <ul className="space-y-1.5">
            {business.serviceRecommendations.map((s, idx) => (
              <li key={idx} className="flex items-center justify-between gap-2 p-2 rounded-lg border border-gray-100 bg-gray-50">
                <div>
                  <p className="font-semibold text-[#101413]">{s.name}</p>
                  <p className="text-[10px] text-gray-500">{s.reason}</p>
                </div>
                <span className="shrink-0 text-[11px] font-bold text-[#0da66c]">
                  {s.inCatalog ? (s.basePrice !== null ? money(s.basePrice) : "In catalog") : "Suggested"}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-gray-100">
          {business.alreadyLead ? (
            <Link href={business.leadId ? `/leads/${business.leadId}` : "/leads"} className={primaryButton}>
              <CheckCircle2 size={13} /> Open CRM Lead
            </Link>
          ) : (
            <button type="button" className={primaryButton} onClick={() => onSaveToCrm(business)} disabled={saving}>
              <Plus size={13} /> {saving ? "Saving..." : "Save to CRM"}
            </button>
          )}
          {business.website && (
            <button
              type="button"
              onClick={() => void runLiveWebsiteInspect(business)}
              disabled={inspecting}
              className={secondaryButton}
            >
              {inspecting ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
              {enrichment ? "Re-scan Site & Contacts" : "Inspect Site & Contacts"}
            </button>
          )}
          {business.googleMapsUrl && (
            <a href={business.googleMapsUrl} target="_blank" rel="noopener noreferrer" className={secondaryButton}>
              <ExternalLink size={13} /> View on {business.source === "OpenStreetMap" ? "OSM" : "Maps"}
            </a>
          )}
        </div>
      </div>
    </Modal>
  );
}
