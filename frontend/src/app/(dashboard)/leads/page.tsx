"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AddLeadModal } from "@/features/leads/components/add-lead-modal";
import { ImportCSVModal } from "@/features/leads/components/import-csv-modal";
import { LeadInspector } from "@/features/leads/components/lead-inspector";
import { LeadStageSelect } from "@/features/leads/components/lead-stage";
import { STAGES, apiError, displayHost, formatDate, type Lead, type LeadStage } from "@/features/leads/lead-model";
import {
  Plus,
  Upload,
  Download,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Search,
  Users,
  Handshake,
  Target,
  CalendarCheck,
  Compass,
  Map,
  AlertCircle,
  Loader2,
} from "lucide-react";

const PAGE_SIZE = 20;
const ACTIVE: LeadStage[] = ["Qualified", "Interested", "Meeting", "Requirements", "Proposal", "Negotiation"];

export default function LeadsPage() {
  const searchParams = useSearchParams();
  const [leads, setLeads] = useState<Lead[]>([]);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [stage, setStage] = useState<string>("All");
  const [newToday, setNewToday] = useState(searchParams.get("new") === "today");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [inspectedId, setInspectedId] = useState<string | null>(searchParams.get("selected"));

  // Debounce typing so each keystroke does not hit the API.
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE) });
      if (stage !== "All") params.set("stage", stage);
      if (search) params.set("search", search);
      if (newToday) params.set("new", "today");
      const res = await fetch(`/api/leads?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) {
        setLoadError(await apiError(res, "Could not load leads"));
        return;
      }
      const data = await res.json();
      setLeads(Array.isArray(data.leads) ? data.leads : []);
      setCounts(data.counts ?? null);
      setTotal(typeof data.total === "number" ? data.total : 0);
    } catch {
      setLoadError("Could not reach the server");
    } finally {
      setLoading(false);
    }
  }, [page, stage, search, newToday]);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  const moveStage = async (lead: Lead, next: LeadStage, lostReason?: string) => {
    setActionError(null);
    const res = await fetch(`/api/leads/${encodeURIComponent(lead.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage: next, lostReason }),
    });
    if (!res.ok) {
      const msg = await apiError(res, "Could not change the stage");
      setActionError(`${lead.businessName}: ${msg}`);
      return;
    }
    await fetchLeads();
  };

  const inspected = leads.find((l) => l.id === inspectedId) ?? null;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const c = (k: string) => counts?.[k] ?? 0;
  const activeCount = ACTIVE.reduce((sum, s) => sum + c(s), 0);

  const kpis = [
    { label: "All leads", value: c("All"), icon: <Users size={17} />, tone: "bg-blue-50 text-blue-600 border-blue-100" },
    { label: "In active pipeline", value: activeCount, icon: <Target size={17} />, tone: "bg-sky-50 text-sky-600 border-sky-100" },
    { label: "Meeting or later", value: c("Meeting") + c("Requirements") + c("Proposal") + c("Negotiation"), icon: <CalendarCheck size={17} />, tone: "bg-violet-50 text-violet-600 border-violet-100" },
    { label: "Won", value: c("Won"), icon: <Handshake size={17} />, tone: "bg-emerald-50 text-emerald-600 border-emerald-100" },
  ];

  const tabs = [{ key: "All", label: "All" }, ...STAGES.map((s) => ({ key: s, label: s }))];
  const isFiltered = stage !== "All" || search !== "" || newToday;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#171918] tracking-tight">Leads</h1>
          <p className="text-xs text-[#68717D] mt-0.5">Every prospect, its pipeline stage and what happened next.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/leads/export"
            className="h-8 px-3 rounded-lg border border-[#E7E7E2] bg-white hover:bg-gray-50 text-xs font-semibold text-[#171918] inline-flex items-center gap-1.5 shadow-2xs"
          >
            <Download size={13} className="text-gray-500" /> Export CSV
          </a>
          <button
            onClick={() => setImportModalOpen(true)}
            className="h-8 px-3 rounded-lg border border-[#E7E7E2] bg-white hover:bg-gray-50 text-xs font-semibold text-[#171918] inline-flex items-center gap-1.5 shadow-2xs"
          >
            <Upload size={13} className="text-gray-500" /> Import
          </button>
          <button
            onClick={() => setAddModalOpen(true)}
            className="h-8 px-3.5 rounded-lg bg-[#171918] hover:bg-[#232B29] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-xs"
          >
            <Plus size={14} /> Add lead
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div key={k.label} className="p-4 rounded-xl bg-white border border-[#E7E7E2] shadow-2xs flex items-center gap-3">
            <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${k.tone}`}>{k.icon}</span>
            <div>
              <div className="text-xl font-bold text-[#171918]">{counts ? k.value.toLocaleString("en-IN") : "—"}</div>
              <div className="text-xs text-[#68717D]">{k.label}</div>
            </div>
          </div>
        ))}
      </div>

      <div role="tablist" aria-label="Filter by stage" className="flex items-center gap-1 border-b border-[#E7E7E2] text-xs font-semibold overflow-x-auto">
        {tabs.map((tab) => {
          const isActive = stage === tab.key;
          return (
            <button
              key={tab.key}
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setStage(tab.key);
                setPage(1);
              }}
              className={`pb-2.5 px-3 border-b-2 whitespace-nowrap flex items-center gap-1.5 ${
                isActive ? "border-[#25835B] text-[#171918] font-bold" : "border-transparent text-[#68717D] hover:text-[#171918]"
              }`}
            >
              {tab.label}
              <span className="text-gray-400 font-normal">({counts ? c(tab.key) : "…"})</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        aria-pressed={newToday}
        onClick={() => {
          setNewToday((v) => !v);
          setPage(1);
        }}
        className={`h-9 px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 ${
          newToday ? "bg-[#171918] text-white border-[#171918]" : "bg-white text-[#171918] border-[#E7E7E2] hover:bg-gray-50"
        }`}
        title="Leads added by today's daily discovery, best score first"
      >
        New today (daily discovery)
      </button>
      <div className="relative max-w-md flex-1 min-w-[14rem]">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search name, contact, email, domain or city"
          aria-label="Search leads"
          className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-[#E7E7E2] bg-white focus:outline-none focus:ring-1 focus:ring-[#171918]"
        />
      </div>
      </div>

      {actionError && (
        <div role="alert" className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5"><AlertCircle size={14} /> {actionError}</span>
          <button onClick={() => setActionError(null)} className="font-semibold hover:underline">Dismiss</button>
        </div>
      )}

      <div className="flex flex-col xl:flex-row items-start gap-5">
        <div className="flex-1 w-full bg-white rounded-xl border border-[#E7E7E2] shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAF9F6] border-b border-[#E7E7E2] text-[#68717D] text-[11px]">
                <tr>
                  <th scope="col" className="py-3 px-3.5 font-semibold">Business</th>
                  <th scope="col" className="py-3 px-3 font-semibold">Contact</th>
                  <th scope="col" className="py-3 px-3 font-semibold">City</th>
                  <th scope="col" className="py-3 px-3 font-semibold">Stage</th>
                  <th scope="col" className="py-3 px-3 font-semibold">Score</th>
                  <th scope="col" className="py-3 px-3 font-semibold">Source</th>
                  <th scope="col" className="py-3 px-3 font-semibold">Updated</th>
                  <th scope="col" className="py-3 px-3 font-semibold text-right"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {loading && leads.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-gray-400">
                      <Loader2 size={18} className="animate-spin inline-block mr-2" /> Loading leads…
                    </td>
                  </tr>
                ) : loadError ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center">
                      <p className="font-bold text-red-700 text-sm">{loadError}</p>
                      <button onClick={fetchLeads} className="mt-3 px-3 py-1.5 rounded-lg border border-gray-300 text-xs font-semibold hover:bg-gray-50">
                        Try again
                      </button>
                    </td>
                  </tr>
                ) : leads.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-16 text-center text-gray-500">
                      {isFiltered ? (
                        <p className="text-sm">No leads match this filter.</p>
                      ) : (
                        <div className="flex flex-col items-center gap-2 max-w-sm mx-auto">
                          <div className="w-12 h-12 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-200">
                            <Compass size={22} />
                          </div>
                          <p className="font-bold text-gray-800 text-sm">No leads yet</p>
                          <p className="text-xs text-gray-500">Find businesses on the map, import a CSV, or add one by hand.</p>
                          <div className="flex flex-wrap items-center justify-center gap-2 mt-3">
                            <Link href="/map-explorer" className="px-3.5 py-1.5 rounded-lg bg-[#111614] hover:bg-black text-white text-xs font-semibold inline-flex items-center gap-1.5">
                              <Map size={13} /> Open Map Explorer
                            </Link>
                            <button onClick={() => setAddModalOpen(true)} className="px-3 py-1.5 rounded-lg border border-gray-300 bg-white text-gray-700 text-xs font-semibold hover:bg-gray-50">
                              Add a lead
                            </button>
                          </div>
                        </div>
                      )}
                    </td>
                  </tr>
                ) : (
                  leads.map((lead) => {
                    const isInspected = inspectedId === lead.id;
                    return (
                      <tr
                        key={lead.id}
                        onClick={() => setInspectedId(lead.id)}
                        className={`cursor-pointer ${isInspected ? "bg-blue-50/40" : "hover:bg-[#FAF9F6]/80"}`}
                      >
                        <td className="py-3 px-3.5">
                          <div className="font-bold text-[#171918] truncate max-w-[200px]">{lead.businessName}</div>
                          <div className="text-[10px] text-gray-400 truncate max-w-[200px]">
                            {displayHost(lead.website) ?? lead.category ?? ""}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-gray-600 text-[11px]">
                          <div className="truncate max-w-[160px]">{lead.contactName || lead.email || lead.phone || <span className="text-gray-300">—</span>}</div>
                        </td>
                        <td className="py-3 px-3 text-gray-600 text-[11px] whitespace-nowrap">{lead.city || <span className="text-gray-300">—</span>}</td>
                        <td className="py-3 px-3" onClick={(e) => e.stopPropagation()}>
                          <LeadStageSelect stage={lead.stage} allowed={lead.allowedNextStages} onMove={(s, r) => moveStage(lead, s, r)} />
                        </td>
                        <td className="py-3 px-3 text-[11px] font-semibold text-gray-700">{lead.opportunityScore ?? <span className="text-gray-300 font-normal">—</span>}</td>
                        <td className="py-3 px-3 text-gray-600 text-[11px] whitespace-nowrap truncate max-w-[140px]">{lead.source}</td>
                        <td className="py-3 px-3 text-gray-400 text-[11px] whitespace-nowrap">{formatDate(lead.updatedAt)}</td>
                        <td className="py-3 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <Link
                            href={`/leads/${encodeURIComponent(lead.id)}`}
                            className="p-1 rounded text-gray-400 hover:text-black hover:bg-gray-100 inline-flex"
                            aria-label={`Open ${lead.businessName}`}
                          >
                            <ExternalLink size={13} />
                          </Link>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="p-3.5 border-t border-[#E7E7E2] flex items-center justify-between text-xs text-[#68717D]">
            <span>
              {total === 0 ? "0 leads" : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total.toLocaleString("en-IN")}`}
            </span>
            <div className="flex items-center gap-2">
              <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1} aria-label="Previous page" className="p-1 rounded border border-[#E7E7E2] disabled:opacity-30 hover:bg-gray-50">
                <ChevronLeft size={14} />
              </button>
              <span>Page {page} of {totalPages}</span>
              <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} aria-label="Next page" className="p-1 rounded border border-[#E7E7E2] disabled:opacity-30 hover:bg-gray-50">
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>

        {inspected && (
          <LeadInspector lead={inspected} onClose={() => setInspectedId(null)} onMove={(s, r) => moveStage(inspected, s, r)} />
        )}
      </div>

      <AddLeadModal isOpen={addModalOpen} onClose={() => setAddModalOpen(false)} onLeadCreated={fetchLeads} />
      <ImportCSVModal isOpen={importModalOpen} onClose={() => setImportModalOpen(false)} onImportComplete={fetchLeads} />
    </div>
  );
}
