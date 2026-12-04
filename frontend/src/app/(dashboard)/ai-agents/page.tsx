"use client";

import { useCallback, useEffect, useState } from "react";
import { Bot, CheckCircle2, Clock, Loader2, Play, XCircle } from "lucide-react";
import { bodyError, formatDate, inputClass, labelClass, primaryButton, secondaryButton } from "@/features/business/model";
import { EmptyState, useNotice } from "@/features/business/ui";
import { useCurrentUser } from "@/lib/hooks/use-current-user";

interface Agent {
  agentId: string;
  name: string;
  category: string;
  role: string;
  description: string;
  available: boolean;
  engine: string | null;
  requiresApproval: boolean;
}

interface Run {
  runId: string;
  agentId: string;
  agentName: string;
  status: string;
  input: Record<string, unknown> | null;
  output: Record<string, unknown> | null;
  durationMs: number;
  createdAt: string;
}

const STATUS_STYLE: Record<string, string> = {
  COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  AWAITING_APPROVAL: "bg-amber-50 text-amber-800 border-amber-200",
  RUNNING: "bg-blue-50 text-blue-700 border-blue-200",
  FAILED: "bg-red-50 text-red-700 border-red-200",
};

function Output({ value }: { value: Record<string, unknown> | null }) {
  if (!value) return <p className="text-[11px] text-gray-400">No output stored.</p>;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
      {Object.entries(value).map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="font-semibold text-gray-500">{k}</dt>
          <dd className="text-[#101413] break-words">
            {Array.isArray(v) ? (v.length ? v.join("; ") : "none") : v !== null && typeof v === "object" ? JSON.stringify(v) : String(v ?? "none")}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** A focused number field changes value under the scroll wheel; blur it so scrolling the page can't alter it. */
const blurOnWheel = (e: React.WheelEvent<HTMLInputElement>) => e.currentTarget.blur();

function LeadScoreForm({ onRun, busy }: { onRun: (input: Record<string, unknown>) => void; busy: boolean }) {
  const [name, setName] = useState("");
  const [hasWebsite, setHasWebsite] = useState(true);
  const [websiteScore, setWebsiteScore] = useState("");
  const [rating, setRating] = useState("");
  const [reviews, setReviews] = useState("");
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        onRun({ businessName: name, hasWebsite, websiteScore: hasWebsite ? num(websiteScore) : null, rating: num(rating), reviewsCount: num(reviews) });
      }}
    >
      <div className="sm:col-span-2">
        <label htmlFor="ls-name" className={labelClass}>Business name</label>
        <input id="ls-name" required className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <label className="flex items-center gap-2 text-xs text-[#101413] sm:col-span-2">
        <input type="checkbox" checked={hasWebsite} onChange={(e) => setHasWebsite(e.target.checked)} /> Has a website
      </label>
      {hasWebsite && (
        <div>
          <label htmlFor="ls-ws" className={labelClass}>Website audit score (0-100, blank if not audited)</label>
          <input id="ls-ws" type="number" onWheel={blurOnWheel} min={0} max={100} className={inputClass} value={websiteScore} onChange={(e) => setWebsiteScore(e.target.value)} />
        </div>
      )}
      <div>
        <label htmlFor="ls-rating" className={labelClass}>Google rating (blank if unknown)</label>
        <input id="ls-rating" type="number" onWheel={blurOnWheel} min={0} max={5} step={0.1} className={inputClass} value={rating} onChange={(e) => setRating(e.target.value)} />
      </div>
      <div>
        <label htmlFor="ls-reviews" className={labelClass}>Number of reviews (blank if unknown)</label>
        <input id="ls-reviews" type="number" onWheel={blurOnWheel} min={0} className={inputClass} value={reviews} onChange={(e) => setReviews(e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <button type="submit" className={primaryButton} disabled={busy}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Score
        </button>
      </div>
    </form>
  );
}

function ReplyForm({ onRun, busy }: { onRun: (input: Record<string, unknown>) => void; busy: boolean }) {
  const [text, setText] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        onRun({ replyText: text });
      }}
    >
      <div>
        <label htmlFor="rc-text" className={labelClass}>Reply text</label>
        <textarea id="rc-text" required rows={4} className={inputClass} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <button type="submit" className={primaryButton} disabled={busy}>
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />} Classify
      </button>
    </form>
  );
}

export default function AiAgentsPage() {
  const { flash, view: notice } = useNotice();
  const user = useCurrentUser();
  const isAdmin = ["owner", "founder", "admin"].includes(String(user?.role ?? "").toLowerCase());
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string>("lead-qualification");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Run | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, r] = await Promise.all([fetch("/api/agents", { cache: "no-store" }), fetch("/api/agents/runs", { cache: "no-store" })]);
      const [ad, rd] = await Promise.all([a.json().catch(() => ({})), r.json().catch(() => ({}))]);
      if (!a.ok) throw new Error(bodyError(ad, "Could not load agents"));
      setAgents(ad.agents ?? []);
      setRuns(r.ok ? rd.runs ?? [] : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load agents");
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (agentId: string, input: Record<string, unknown>) => {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch(`/api/agents/${agentId}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "The agent could not run"));
      setResult({
        runId: data.runId,
        agentId,
        agentName: data.agentName,
        status: data.status,
        input,
        output: data.outputPayload ?? null,
        durationMs: data.durationMs,
        createdAt: new Date().toISOString(),
      });
      load();
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "The agent could not run");
    } finally {
      setBusy(false);
    }
  };

  const approve = async (runId: string) => {
    const res = await fetch(`/api/agents/runs/${runId}/approve`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) flash("error", bodyError(data, "Could not approve the run"));
    else flash("ok", "Approved and run");
    load();
  };

  const working = agents?.filter((a) => a.available) ?? [];
  const planned = agents?.filter((a) => !a.available) ?? [];
  const current = working.find((a) => a.agentId === selected) ?? working[0];

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <header>
        <h1 className="font-serif text-2xl font-bold text-[#101413]">AI agents</h1>
        <p className="text-xs text-gray-500 mt-1 max-w-2xl">
          Helpers that do one job each. Today {working.length || "two"} of them work, using fixed rules you can read (no AI model is called and
          nothing is sent anywhere). The rest are listed as planned and do not run.
        </p>
      </header>

      {error && <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">{error}</p>}

      {agents === null && !error ? (
        <p className="text-xs text-gray-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> Loading…</p>
      ) : (
        agents && (
          <>
            <section aria-label="Working agents" className="grid gap-4 lg:grid-cols-[260px_1fr]">
              <ul className="space-y-2">
                {working.map((a) => (
                  <li key={a.agentId}>
                    <button
                      onClick={() => {
                        setSelected(a.agentId);
                        setResult(null);
                      }}
                      className={`w-full text-left p-3 rounded-xl border text-xs ${current?.agentId === a.agentId ? "border-[#101413] bg-white" : "border-gray-200 bg-white hover:border-gray-400"}`}
                    >
                      <span className="font-bold text-[#101413] block">{a.name}</span>
                      <span className="text-gray-500">{a.role}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {current && (
                <div className="bg-white rounded-2xl border border-gray-200 p-5 space-y-4">
                  <div>
                    <h2 className="text-sm font-bold text-[#101413]">{current.name}</h2>
                    <p className="text-[11px] text-gray-500">{current.engine} · uses one credit per run</p>
                  </div>
                  {current.agentId === "lead-qualification" ? (
                    <LeadScoreForm busy={busy} onRun={(input) => run(current.agentId, input)} />
                  ) : current.agentId === "reply-classification" ? (
                    <ReplyForm busy={busy} onRun={(input) => run(current.agentId, input)} />
                  ) : (
                    <p className="text-xs text-gray-500">This agent has no form yet.</p>
                  )}
                  {result && result.agentId === current.agentId && (
                    <div className="p-3 rounded-xl border border-gray-200 bg-gray-50 dark:bg-white/5 dark:border-white/10">
                      <p className="text-[11px] font-bold text-[#101413] mb-2">Result</p>
                      <Output value={result.output} />
                    </div>
                  )}
                </div>
              )}
            </section>

            <section aria-label="Run history" className="bg-white rounded-2xl border border-gray-200">
              <h2 className="text-sm font-bold text-[#101413] px-5 pt-4">Recent runs</h2>
              {runs && runs.length > 0 ? (
                <ul className="divide-y divide-gray-100">
                  {runs.map((r) => (
                    <li key={r.runId} className="px-5 py-3">
                      <details>
                        <summary className="flex flex-wrap items-center gap-2 cursor-pointer text-xs">
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${STATUS_STYLE[r.status] ?? "bg-gray-50 text-gray-600 border-gray-200"}`}>
                            {r.status === "COMPLETED" ? <CheckCircle2 size={10} className="inline mr-1" /> : r.status === "FAILED" ? <XCircle size={10} className="inline mr-1" /> : <Clock size={10} className="inline mr-1" />}
                            {r.status.replace(/_/g, " ").toLowerCase()}
                          </span>
                          <span className="font-semibold text-[#101413]">{r.agentName}</span>
                          <span className="text-gray-500">{formatDate(r.createdAt)}</span>
                          {r.status === "AWAITING_APPROVAL" && isAdmin && (
                            <button
                              className={`${secondaryButton} ml-auto`}
                              onClick={(e) => {
                                e.preventDefault();
                                approve(r.runId);
                              }}
                            >
                              Approve
                            </button>
                          )}
                        </summary>
                        <div className="grid gap-3 sm:grid-cols-2 mt-3">
                          <div>
                            <p className="text-[10px] uppercase tracking-wide text-gray-400 mb-1">Input</p>
                            <Output value={r.input} />
                          </div>
                          <div>
                            <p className="text-[10px] uppercase tracking-wide text-gray-400 mb-1">Output</p>
                            <Output value={r.output} />
                          </div>
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<Bot size={18} />} title="No runs yet" body="Runs you start above are stored here with their input and output." />
              )}
            </section>

            <section aria-label="Planned agents" className="bg-white rounded-2xl border border-gray-200 p-5">
              <h2 className="text-sm font-bold text-[#101413]">Planned ({planned.length})</h2>
              <p className="text-[11px] text-gray-500 mb-3">Not built yet. They don’t run, so they can’t produce made-up results.</p>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {planned.map((a) => (
                  <li key={a.agentId} className="p-3 rounded-xl border border-dashed border-gray-200 text-xs">
                    <span className="font-semibold text-[#101413] block">{a.name}</span>
                    <span className="text-gray-500">{a.description}</span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )
      )}
      {notice}
    </div>
  );
}
