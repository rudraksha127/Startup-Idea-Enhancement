"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, CheckCircle2, Gauge, Loader2, Play, Search, XCircle } from "lucide-react";
import { bodyError, formatDate, inputClass, labelClass, primaryButton } from "@/features/business/model";
import { EmptyState, useNotice } from "@/features/business/ui";

interface Issue {
  type: "critical" | "warning" | "passed";
  title: string;
  detail: string;
}

interface Audit {
  auditId: string;
  leadId: string;
  businessName: string;
  website: string | null;
  performanceScore: number;
  seoScore: number;
  accessibilityScore: number;
  mobileScore: number;
  detectedTech: string[];
  issues: Issue[];
  createdAt: string;
}

interface LeadOption {
  leadId: string;
  businessName: string;
  website?: string;
}

const ISSUE_ICON = {
  critical: <XCircle size={13} className="text-red-600 shrink-0 mt-0.5" />,
  warning: <AlertTriangle size={13} className="text-amber-600 shrink-0 mt-0.5" />,
  passed: <CheckCircle2 size={13} className="text-emerald-600 shrink-0 mt-0.5" />,
};

function Score({ label, value }: { label: string; value: number }) {
  const tone = value >= 80 ? "text-emerald-700" : value >= 50 ? "text-amber-700" : "text-red-700";
  return (
    <div className="p-3 rounded-xl border border-gray-200 bg-gray-50 dark:bg-white/5 dark:border-white/10 text-center">
      <p className={`text-lg font-bold ${tone}`}>{Math.round(value)}</p>
      <p className="text-[10px] uppercase tracking-wide text-gray-500">{label}</p>
    </div>
  );
}

function AuditsInner() {
  const searchParams = useSearchParams();
  const { flash, view: notice } = useNotice();
  const [audits, setAudits] = useState<Audit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [leadQuery, setLeadQuery] = useState(searchParams.get("search") || searchParams.get("url") || "");
  const [leadOptions, setLeadOptions] = useState<LeadOption[]>([]);
  const [running, setRunning] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/audits", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not load audits"));
      setAudits(data.audits ?? []);
      setSelected((s) => s ?? data.audits?.[0]?.auditId ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load audits");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const q = leadQuery.trim();
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/leads?limit=20${q ? `&search=${encodeURIComponent(q)}` : ""}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setLeadOptions((data.leads ?? []).filter((l: LeadOption) => l.website));
    }, 250);
    return () => clearTimeout(timer);
  }, [leadQuery]);

  const runAudit = async (lead: LeadOption) => {
    setRunning(lead.leadId);
    try {
      const res = await fetch(`/api/leads/${lead.leadId}/audit`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "The audit failed"));
      if (!data.audit) {
        flash("error", data.dataMode === "unreachable" ? `${lead.website} could not be reached, so nothing was measured.` : "Nothing was measured.");
        return;
      }
      flash("ok", `Audited ${lead.businessName}`);
      setSelected(data.audit.auditId);
      await load();
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "The audit failed");
    } finally {
      setRunning(null);
    }
  };

  const current = audits?.find((a) => a.auditId === selected) ?? null;

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <header>
        <h1 className="font-serif text-2xl font-bold text-[#101413]">Website audits</h1>
        <p className="text-xs text-gray-500 mt-1 max-w-2xl">
          Fetch a lead’s website and check it for common problems (HTTPS, mobile tag, page weight, search basics). Scores come from these checks of
          the live page; they are indicators, not Google Lighthouse results.
        </p>
      </header>

      <section aria-label="Run an audit" className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3">
        <div>
          <label htmlFor="lead-q" className={labelClass}>
            Audit a lead’s website
          </label>
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input id="lead-q" className={`${inputClass} pl-8`} placeholder="Search your leads by name" value={leadQuery} onChange={(e) => setLeadQuery(e.target.value)} />
          </div>
        </div>
        {leadOptions.length > 0 ? (
          <ul className="divide-y divide-gray-100 border border-gray-100 rounded-xl max-h-56 overflow-auto">
            {leadOptions.map((l) => (
              <li key={l.leadId} className="flex items-center gap-3 px-3 py-2 text-xs">
                <span className="font-semibold text-[#101413] truncate">{l.businessName}</span>
                <span className="text-gray-500 truncate flex-1">{l.website}</span>
                <button className={primaryButton} disabled={running !== null} onClick={() => runAudit(l)}>
                  {running === l.leadId ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Audit
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[11px] text-gray-500">
            No leads with a website match. Audits run on leads, so{" "}
            <Link href="/leads" className="underline font-semibold">
              add the business as a lead
            </Link>{" "}
            with its website first.
          </p>
        )}
      </section>

      {error && <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">{error}</p>}

      {audits && audits.length === 0 ? (
        <section aria-label="Audit history" className="bg-white rounded-2xl border border-gray-200">
          <EmptyState icon={<Gauge size={18} />} title="No audits yet" body="Audits you run are stored with the lead and listed here." />
        </section>
      ) : (
        audits && (
          <section aria-label="Audit history" className="grid gap-4 lg:grid-cols-[300px_1fr]">
            <ul className="space-y-2">
              {audits.map((a) => (
                <li key={a.auditId}>
                  <button
                    onClick={() => setSelected(a.auditId)}
                    className={`w-full text-left p-3 rounded-xl border bg-white text-xs ${selected === a.auditId ? "border-[#101413]" : "border-gray-200 hover:border-gray-400"}`}
                  >
                    <span className="font-bold text-[#101413] block truncate">{a.businessName}</span>
                    <span className="text-gray-500 block truncate">{a.website ?? "No website on the lead"}</span>
                    <span className="text-gray-400">{formatDate(a.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
            {current && (
              <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="flex-1 min-w-0">
                    <h2 className="text-sm font-bold text-[#101413]">{current.businessName}</h2>
                    <p className="text-[11px] text-gray-500 break-all">
                      {current.website} · audited {formatDate(current.createdAt)}
                    </p>
                  </div>
                  <Link href={`/leads/${current.leadId}`} className="text-xs underline font-semibold text-[#101413]">
                    Open lead
                  </Link>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <Score label="Speed" value={current.performanceScore} />
                  <Score label="Mobile" value={current.mobileScore} />
                  <Score label="Search basics" value={current.seoScore} />
                  <Score label="Accessibility" value={current.accessibilityScore} />
                </div>
                {current.detectedTech.length > 0 && (
                  <p className="text-[11px] text-gray-500">Built with: {current.detectedTech.join(", ")}</p>
                )}
                <ul className="space-y-2">
                  {current.issues.map((i, idx) => (
                    <li key={idx} className="flex gap-2 text-xs">
                      {ISSUE_ICON[i.type] ?? ISSUE_ICON.warning}
                      <span>
                        <span className="font-semibold text-[#101413]">{i.title}.</span> <span className="text-gray-600">{i.detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )
      )}
      {notice}
    </div>
  );
}

export default function AuditsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-gray-500">Loading website audits...</div>}>
      <AuditsInner />
    </Suspense>
  );
}
