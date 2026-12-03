"use client";

import { Loader2, Gauge, AlertTriangle } from "lucide-react";
import { ScoreRing } from "./score-ring";
import { formatDate, type Lead } from "@/features/leads/lead-model";

interface AuditTabProps {
  lead: Lead;
  running: boolean;
  lastRun?: { dataMode: string; issues?: unknown[] } | null;
  onRun: () => void;
}

const isPassed = (issue: unknown) =>
  !!issue && typeof issue === "object" && (issue as Record<string, unknown>).type === "passed";

function issueText(issue: unknown): string {
  if (typeof issue === "string") return issue;
  if (issue && typeof issue === "object") {
    const o = issue as Record<string, unknown>;
    return [o.title, o.detail, o.message].filter((x) => typeof x === "string").join(" — ") || JSON.stringify(issue);
  }
  return String(issue);
}

/**
 * The latest stored audit. These scores are heuristics from one fetch of the home page's HTML
 * (no browser, no Lighthouse), and the UI says so.
 */
export function AuditTab({ lead, running, lastRun, onRun }: AuditTabProps) {
  const audit = lead.latestAudit;
  const problems = audit ? audit.issues.filter((i) => !isPassed(i)) : [];
  const passed = audit ? audit.issues.filter(isPassed) : [];
  // The engine labels a page with no known framework "Custom HTML": that is a guess, not a detection.
  const tech = audit ? audit.detectedTech.filter((t) => t !== "Custom HTML") : [];
  const runButton = (
    <button
      onClick={onRun}
      disabled={running}
      className="h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-[#101513] hover:bg-[#1a2c27] text-white text-xs font-bold disabled:opacity-60"
    >
      {running ? <Loader2 size={12} className="animate-spin" /> : <Gauge size={12} />}
      {audit ? "Run again" : "Run website audit"}
    </button>
  );

  return (
    <div className="space-y-4">
      {lastRun?.dataMode === "unreachable" && (
        <div role="alert" className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          <span>The website could not be reached, so nothing was measured or stored. {lastRun.issues?.map(issueText).join(" ")}</span>
        </div>
      )}
      {lastRun?.dataMode === "no_website" && (
        <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
          This lead has no website on file, so there is nothing to measure. Having no website was scored as a strong opportunity.
        </div>
      )}

      {!audit ? (
        <div className="p-8 bg-white rounded-xl border border-gray-200 text-center space-y-2">
          <p className="font-bold text-sm">No audit yet</p>
          <p className="text-xs text-gray-500 max-w-md mx-auto">
            {lead.website
              ? "The audit fetches the website once and checks basic speed, SEO, accessibility and mobile signals."
              : "Add a website to this lead to audit it."}
          </p>
          <div className="pt-2">{runButton}</div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-gray-500">
              Audited {formatDate(audit.createdAt, true)}. Heuristic scores from one HTML fetch, not a browser or Lighthouse run.
            </p>
            {runButton}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <ScoreRing label="Performance" score={audit.performanceScore} color="#ef4444" subtext="Server response time" />
            <ScoreRing label="SEO" score={audit.seoScore} color="#f59e0b" subtext="Title, description, H1, schema" />
            <ScoreRing label="Accessibility" score={audit.accessibilityScore} color="#2563eb" subtext="Title, H1, viewport" />
            <ScoreRing label="Mobile" score={audit.mobileScore} color="#0da66c" subtext="Viewport tag + speed" />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="p-4 bg-white rounded-xl border border-gray-200">
              <h4 className="font-bold mb-2">Issues found ({problems.length})</h4>
              {problems.length === 0 ? (
                <p className="text-gray-400">None detected by these checks.</p>
              ) : (
                <ul className="list-disc pl-4 space-y-1 text-gray-700">
                  {problems.map((issue, i) => (
                    <li key={i}>{issueText(issue)}</li>
                  ))}
                </ul>
              )}
              {passed.length > 0 && (
                <p className="mt-2 text-emerald-700">Passed: {passed.map(issueText).join("; ")}</p>
              )}
            </div>
            <div className="p-4 bg-white rounded-xl border border-gray-200">
              <h4 className="font-bold mb-2">Technology detected</h4>
              {tech.length === 0 ? (
                <p className="text-gray-400">No known framework recognised (checks: Next.js, WordPress, Shopify, jQuery).</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {tech.map((t) => (
                    <span key={t} className="px-2 py-0.5 rounded-md bg-gray-100 border border-gray-200 text-gray-700">{t}</span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
