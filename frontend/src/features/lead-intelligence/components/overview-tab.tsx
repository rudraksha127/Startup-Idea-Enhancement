"use client";

import { ExternalLink } from "lucide-react";
import { LeadStageBadge } from "@/features/leads/components/lead-stage";
import { displayHost, formatDate, type Lead } from "@/features/leads/lead-model";

/** Stored facts about the lead and its stage history. Nothing here is generated. */
export function OverviewTab({ lead }: { lead: Lead }) {
  const facts: Array<[string, React.ReactNode]> = [
    ["Contact person", lead.contactName],
    ["Email", lead.email && <a href={`mailto:${lead.email}`} className="text-blue-600 hover:underline">{lead.email}</a>],
    ["Phone", lead.phone],
    [
      "Website",
      lead.website && (
        <a href={lead.website} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-1">
          {displayHost(lead.website)} <ExternalLink size={10} />
        </a>
      ),
    ],
    ["Category", lead.category || undefined],
    ["Address", lead.address],
    ["City", lead.city],
    ["Google rating", lead.rating !== undefined ? `★ ${lead.rating}${lead.reviewCount !== undefined ? ` (${lead.reviewCount} reviews)` : ""}` : undefined],
    ["Source", lead.sourceAttribution ? `${lead.source} — ${lead.sourceAttribution}` : lead.source],
    ["Added", formatDate(lead.createdAt, true)],
  ];
  const history = lead.stageHistory ?? [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
      <div className="p-4 bg-white rounded-xl border border-gray-200">
        <h4 className="font-bold mb-3 text-sm">Details</h4>
        <dl className="space-y-2">
          {facts.map(([label, value]) => (
            <div key={label} className="flex gap-3">
              <dt className="w-28 shrink-0 text-gray-500">{label}</dt>
              <dd className={`min-w-0 break-words ${value ? "text-gray-800" : "text-gray-400"}`}>{value || "Not recorded"}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="p-4 bg-white rounded-xl border border-gray-200">
        <h4 className="font-bold mb-3 text-sm">Stage history</h4>
        {history.length === 0 ? (
          <p className="text-gray-400">No stage changes recorded.</p>
        ) : (
          <ol className="space-y-2.5">
            {[...history].reverse().map((e) => (
              <li key={e.eventId} className="flex items-start gap-2">
                <span className="text-gray-400 w-32 shrink-0">{formatDate(e.createdAt, true)}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {e.fromStage ? <LeadStageBadge stage={e.fromStage} /> : <span className="text-gray-500">Created</span>}
                  {e.fromStage && <span className="text-gray-400">→</span>}
                  {e.fromStage && <LeadStageBadge stage={e.toStage} />}
                  {e.reason && e.reason !== "created" && <span className="text-gray-500">“{e.reason}”</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
