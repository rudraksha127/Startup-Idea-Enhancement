"use client";

import { useCallback, useEffect, useState, use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { OverviewTab } from "@/features/lead-intelligence/components/overview-tab";
import { AuditTab } from "@/features/lead-intelligence/components/audit-tab";
import { NotesTab } from "@/features/lead-intelligence/components/notes-tab";
import { ContactsTab } from "@/features/lead-intelligence/components/contacts-tab";
import { LeadStageSelect } from "@/features/leads/components/lead-stage";
import { ConvertLeadDialog } from "@/features/leads/components/convert-lead-dialog";
import { apiError, type Lead, type LeadNote, type LeadStage } from "@/features/leads/lead-model";
import { ChevronRight, Loader2, CheckCircle2, AlertCircle, Trash2, Handshake, Send } from "lucide-react";

interface LeadDetailPageProps {
  params: Promise<{ leadId: string }>;
}

const TABS = ["Overview", "Contacts", "Website audit", "Notes", "Outreach"] as const;
type Tab = (typeof TABS)[number];

export default function LeadDetailPage({ params }: LeadDetailPageProps) {
  const { leadId } = use(params);
  const router = useRouter();
  const [lead, setLead] = useState<Lead | null>(null);
  const [notes, setNotes] = useState<LeadNote[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>("Overview");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ status: number; message: string } | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [auditRunning, setAuditRunning] = useState(false);
  const [lastAuditRun, setLastAuditRun] = useState<{ dataMode: string; issues?: unknown[] } | null>(null);
  const [convertOpen, setConvertOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const path = `/api/leads/${encodeURIComponent(leadId)}`;

  const flash = (kind: "ok" | "error", text: string) => {
    setNotice({ kind, text });
    if (kind === "ok") setTimeout(() => setNotice(null), 4000);
  };

  const load = useCallback(async () => {
    try {
      const [leadRes, notesRes] = await Promise.all([fetch(path, { cache: "no-store" }), fetch(`${path}/notes`, { cache: "no-store" })]);
      if (!leadRes.ok) {
        setLoadError({ status: leadRes.status, message: await apiError(leadRes, "Could not load this lead") });
        return;
      }
      setLoadError(null);
      setLead((await leadRes.json()).lead);
      if (notesRes.ok) setNotes((await notesRes.json()).notes ?? []);
    } catch {
      setLoadError({ status: 0, message: "Could not reach the server" });
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    load();
  }, [load]);

  const moveStage = async (stage: LeadStage, lostReason?: string) => {
    const res = await fetch(path, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage, lostReason }),
    });
    if (!res.ok) {
      flash("error", await apiError(res, "Could not change the stage"));
      return;
    }
    flash("ok", `Moved to ${stage}`);
    await load();
  };

  const runAudit = async () => {
    setAuditRunning(true);
    setLastAuditRun(null);
    try {
      const res = await fetch(`${path}/audit`, { method: "POST" });
      if (!res.ok) {
        flash("error", await apiError(res, "The audit failed"));
        return;
      }
      const data = await res.json();
      setLastAuditRun({ dataMode: data.dataMode, issues: data.issues });
      if (data.dataMode === "live_html") flash("ok", "Audit saved");
      await load();
    } catch {
      flash("error", "Network error: the audit did not run");
    } finally {
      setAuditRunning(false);
    }
  };

  const deleteLead = async () => {
    if (!lead || !window.confirm(`Delete “${lead.businessName}” and its notes and audits? This cannot be undone.`)) return;
    setDeleting(true);
    const res = await fetch(path, { method: "DELETE" });
    if (!res.ok) {
      flash("error", await apiError(res, "Could not delete the lead"));
      setDeleting(false);
      return;
    }
    router.push("/leads");
  };

  if (loading) {
    return (
      <div className="py-24 text-center text-gray-500">
        <Loader2 size={28} className="animate-spin mx-auto mb-3 text-[#0da66c]" />
        <p className="text-sm">Loading lead…</p>
      </div>
    );
  }

  if (!lead || loadError) {
    return (
      <div className="py-24 text-center">
        <h2 className="text-xl font-bold font-serif mb-2">{loadError?.status === 404 ? "Lead not found" : "Could not load this lead"}</h2>
        <p className="text-xs text-gray-500 mb-4">{loadError?.message}</p>
        <Link href="/leads" className="px-4 py-2 rounded-lg bg-[#101513] text-white text-xs font-bold">Back to leads</Link>
      </div>
    );
  }

  const canConvert = lead.allowedNextStages.includes("Won");
  const converted = Boolean(lead.convertedClientId);

  return (
    <div className="space-y-5">
      {notice && (
        <div
          role={notice.kind === "error" ? "alert" : "status"}
          className={`fixed bottom-6 right-6 z-50 p-3 rounded-xl text-xs font-bold shadow-2xl flex items-center gap-2 max-w-sm ${
            notice.kind === "ok" ? "bg-[#101513] text-white" : "bg-red-50 border border-red-200 text-red-800"
          }`}
        >
          {notice.kind === "ok" ? <CheckCircle2 size={16} className="text-[#0da66c]" /> : <AlertCircle size={16} />}
          <span>{notice.text}</span>
          {notice.kind === "error" && (
            <button onClick={() => setNotice(null)} className="ml-2 underline font-semibold">Dismiss</button>
          )}
        </div>
      )}

      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-[#555956]">
        <Link href="/leads" className="hover:text-[#101413]">Leads</Link>
        <ChevronRight size={12} />
        <span className="font-bold text-[#101413] truncate">{lead.businessName}</span>
      </nav>

      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-sm p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs text-gray-500">{[lead.category, lead.city].filter(Boolean).join(" · ") || "No category or city recorded"}</p>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#101413] tracking-tight mt-1 break-words">{lead.businessName}</h1>
          <div className="flex flex-wrap items-center gap-3 mt-3 text-xs">
            <span className="text-gray-500">Stage</span>
            <LeadStageSelect stage={lead.stage} allowed={lead.allowedNextStages} onMove={moveStage} size="md" />
            {lead.stage === "Lost" && lead.lostReason && <span className="text-gray-500">({lead.lostReason})</span>}
          </div>
          {!converted && !canConvert && lead.stage !== "Lost" && (
            <p className="text-[11px] text-gray-400 mt-2">Move the lead to Meeting or later to convert it to a client.</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(lead.email || lead.phone) && lead.stage !== "Lost" && (
            <Link
              href={`/outreach?leadId=${encodeURIComponent(lead.leadId)}`}
              className="h-8 px-3.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Send size={12} /> Draft message
            </Link>
          )}
          {converted ? (
            <Link href="/clients" className="h-8 px-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold inline-flex items-center gap-1.5">
              <Handshake size={12} /> Converted: view clients
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => setConvertOpen(true)}
              disabled={!canConvert}
              className="h-8 px-3.5 rounded-lg bg-[#0da66c] hover:bg-[#0b8c5b] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Handshake size={12} /> Convert to client
            </button>
          )}
          {!converted && (
            <button
              type="button"
              onClick={deleteLead}
              disabled={deleting}
              className="h-8 px-3 rounded-lg border border-gray-300 text-gray-600 hover:text-red-700 hover:border-red-300 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Trash2 size={12} /> Delete
            </button>
          )}
        </div>
      </div>

      <div role="tablist" aria-label="Lead sections" className="border-b border-gray-200 flex items-center gap-1 overflow-x-auto">
        {TABS.map((tab) => (
          <button
            key={tab}
            role="tab"
            aria-selected={activeTab === tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-3 text-xs font-bold border-b-2 whitespace-nowrap ${
              activeTab === tab ? "border-[#101413] text-[#101413]" : "border-transparent text-gray-500 hover:text-black hover:border-gray-300"
            }`}
          >
            {tab}
            {tab === "Notes" && notes.length > 0 && <span className="ml-1 text-gray-400 font-normal">({notes.length})</span>}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {activeTab === "Overview" && <OverviewTab lead={lead} />}
        {activeTab === "Contacts" && <ContactsTab lead={lead} onChanged={load} />}
        {activeTab === "Website audit" && <AuditTab lead={lead} running={auditRunning} lastRun={lastAuditRun} onRun={runAudit} />}
        {activeTab === "Notes" && <NotesTab lead={lead} notes={notes} onNoteAdded={load} />}
        {activeTab === "Outreach" && (
          <div className="p-8 bg-white rounded-xl border border-gray-200 text-center text-xs space-y-2">
            <p className="font-bold text-sm">Outreach is not available yet</p>
            <p className="text-gray-500 max-w-md mx-auto">
              Messages will be drafted here and sent only after you approve them, with opt-outs honoured.
              Until then, log calls and messages as notes.
            </p>
          </div>
        )}
      </div>

      <ConvertLeadDialog
        lead={lead}
        isOpen={convertOpen}
        onClose={() => setConvertOpen(false)}
        onConverted={(r) => {
          flash("ok", r.alreadyConverted ? "Already converted: no new client was created" : "Converted to a client");
          load();
        }}
      />
    </div>
  );
}
