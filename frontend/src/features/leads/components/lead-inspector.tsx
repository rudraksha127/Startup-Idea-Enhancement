"use client";

import Link from "next/link";
import { X, Phone, Mail, Globe, MapPin, User, ArrowRight, ExternalLink } from "lucide-react";
import { LeadStageSelect } from "./lead-stage";
import { displayHost, formatDate, type Lead, type LeadStage } from "../lead-model";

interface LeadInspectorProps {
  lead: Lead;
  onClose: () => void;
  onMove: (stage: LeadStage, lostReason?: string) => Promise<void>;
}

/** Side panel on the leads list. Shows only stored fields; empty ones say so. */
export function LeadInspector({ lead, onClose, onMove }: LeadInspectorProps) {
  const rows: Array<{ icon: React.ReactNode; label: string; value?: React.ReactNode }> = [
    { icon: <User size={13} />, label: "Contact", value: lead.contactName },
    {
      icon: <Mail size={13} />,
      label: "Email",
      value: lead.email && <a href={`mailto:${lead.email}`} className="text-blue-600 hover:underline">{lead.email}</a>,
    },
    { icon: <Phone size={13} />, label: "Phone", value: lead.phone },
    {
      icon: <Globe size={13} />,
      label: "Website",
      value: lead.website && (
        <a href={lead.website} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-0.5">
          {displayHost(lead.website)} <ExternalLink size={10} />
        </a>
      ),
    },
    { icon: <MapPin size={13} />, label: "Location", value: [lead.address, lead.city].filter(Boolean).join(", ") || undefined },
  ];

  return (
    <aside aria-label={`${lead.businessName} details`} className="w-full xl:w-[380px] bg-white rounded-2xl border border-[#E7E7E2] p-5 shadow-lg text-[#171918] space-y-4 shrink-0 overflow-y-auto max-h-[calc(100vh-140px)]">
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-100">
        <div className="min-w-0">
          <h2 className="text-base font-bold truncate">{lead.businessName}</h2>
          <p className="text-[11px] text-gray-500 mt-0.5">
            {lead.category || "No category"} · added {formatDate(lead.createdAt)} · {lead.source}
          </p>
        </div>
        <button onClick={onClose} aria-label="Close details" className="p-1 rounded-lg text-gray-400 hover:text-black hover:bg-gray-100">
          <X size={16} />
        </button>
      </div>

      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-gray-500">Stage</span>
        <LeadStageSelect stage={lead.stage} allowed={lead.allowedNextStages} onMove={onMove} />
      </div>
      {lead.stage === "Lost" && lead.lostReason && (
        <p className="text-[11px] text-gray-600 bg-gray-50 rounded-lg p-2">Lost: {lead.lostReason}</p>
      )}

      <dl className="space-y-2 text-xs">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start gap-2">
            <dt className="flex items-center gap-1.5 text-gray-400 w-24 shrink-0">
              {r.icon} {r.label}
            </dt>
            <dd className={`min-w-0 break-words ${r.value ? "text-gray-800" : "text-gray-400"}`}>{r.value || "Not recorded"}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="p-3 rounded-xl bg-[#FAF9F6] border border-gray-200">
          <div className="text-[11px] text-gray-500">Opportunity score</div>
          <div className="text-lg font-bold mt-0.5">{lead.opportunityScore ?? "—"}</div>
          <div className="text-[10px] text-gray-400">{lead.opportunityScore === undefined ? "Run an audit to score" : "Heuristic, from the audit"}</div>
        </div>
        <div className="p-3 rounded-xl bg-[#FAF9F6] border border-gray-200">
          <div className="text-[11px] text-gray-500">Google rating</div>
          <div className="text-lg font-bold mt-0.5">{lead.rating !== undefined ? `★ ${lead.rating}` : "—"}</div>
          <div className="text-[10px] text-gray-400">
            {lead.reviewCount !== undefined ? `${lead.reviewCount} reviews` : "Not known"}
          </div>
        </div>
      </div>

      <Link
        href={`/leads/${encodeURIComponent(lead.id)}`}
        className="w-full h-9 inline-flex items-center justify-center gap-2 rounded-lg bg-[#101513] hover:bg-[#1a2c27] text-white text-xs font-bold"
      >
        Open lead <ArrowRight size={13} />
      </Link>
    </aside>
  );
}
