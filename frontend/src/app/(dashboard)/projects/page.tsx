"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus, Search, Loader2, FolderKanban, CalendarDays } from "lucide-react";
import {
  apiError,
  formatDate,
  money,
  StatusPill,
  PROJECT_STATUSES,
  inputClass,
  labelClass,
  primaryButton,
  secondaryButton,
  type Client,
  type Invoice,
  type Project,
  type ProjectStatus,
} from "@/features/business/model";
import { EmptyState, useNotice } from "@/features/business/ui";
import { ProjectFormDialog } from "@/features/business/dialogs";

const TABS = ["All", ...PROJECT_STATUSES] as const;

function daysLeft(deadline?: string): string | null {
  if (!deadline) return null;
  const d = Math.ceil((Date.parse(deadline) - Date.now()) / 86_400_000);
  if (Number.isNaN(d)) return null;
  if (d < 0) return `${-d} day${d === -1 ? "" : "s"} overdue`;
  if (d === 0) return "due today";
  return `${d} day${d === 1 ? "" : "s"} left`;
}

/** Edits one project: status, progress, budget and deadline. The API validates every field. */
function ProjectEditor({ project, invoices, onSaved, onError }: { project: Project; invoices: Invoice[]; onSaved: () => void; onError: (m: string) => void }) {
  const [form, setForm] = useState({ status: project.status, progress: project.progress, budget: String(project.budget), deadline: project.deadline?.slice(0, 10) ?? "" });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm({ status: project.status, progress: project.progress, budget: String(project.budget), deadline: project.deadline?.slice(0, 10) ?? "" });
  }, [project]);

  const dirty =
    form.status !== project.status ||
    form.progress !== project.progress ||
    Number(form.budget) !== project.budget ||
    form.deadline !== (project.deadline?.slice(0, 10) ?? "");

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(project.projectId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: form.status,
          progress: Number(form.progress),
          budget: Number(form.budget) || 0,
          ...(form.deadline ? { deadline: form.deadline } : {}),
        }),
      });
      if (!res.ok) onError(await apiError(res, "Could not save the project"));
      else onSaved();
    } catch {
      onError("Could not reach the server");
    } finally {
      setSaving(false);
    }
  };

  const paid = invoices.filter((i) => i.status === "Paid").reduce((s, i) => s + i.amount, 0);
  const due = daysLeft(project.deadline);

  return (
    <section aria-label="Project details" className="xl:col-span-5 bg-white rounded-xl border border-gray-200 p-5 space-y-4 xl:sticky xl:top-4">
      <div>
        <h2 className="text-lg font-bold text-[#101413] break-words">{project.name}</h2>
        <p className="text-xs text-gray-500">
          <Link href="/clients" className="hover:underline">{project.clientName ?? "Client"}</Link>
          {project.type ? ` · ${project.type}` : ""} · started {formatDate(project.createdAt)}
        </p>
        {project.subtitle && <p className="text-xs text-gray-700 mt-2">{project.subtitle}</p>}
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: "Budget", value: money(project.budget) },
          { label: "Invoiced & paid", value: money(paid) },
          { label: "Deadline", value: project.deadline ? formatDate(project.deadline) : "None" },
        ].map((k) => (
          <div key={k.label} className="p-2 rounded-lg bg-gray-50 border border-gray-100">
            <div className="text-sm font-bold">{k.value}</div>
            <div className="text-[10px] text-gray-500">{k.label}</div>
          </div>
        ))}
      </div>
      {due && project.status === "Active" && (
        <p className={`text-[11px] font-semibold ${due.includes("overdue") ? "text-red-700" : "text-gray-500"}`}>{due}</p>
      )}

      <div className="space-y-3 border-t border-gray-100 pt-4">
        <div className="grid grid-cols-2 gap-3">
          <label>
            <span className={labelClass}>Status</span>
            <select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value as ProjectStatus }))} className={inputClass}>
              {PROJECT_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label>
            <span className={labelClass}>Deadline</span>
            <input type="date" value={form.deadline} onChange={(e) => setForm((f) => ({ ...f, deadline: e.target.value }))} className={inputClass} />
          </label>
        </div>
        <label className="block">
          <span className={labelClass}>Progress: {Math.round(form.progress)}%</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={form.progress}
            onChange={(e) => setForm((f) => ({ ...f, progress: Number(e.target.value) }))}
            className="w-full accent-[#0da66c]"
          />
        </label>
        <label className="block">
          <span className={labelClass}>Budget (₹)</span>
          <input type="number" min={0} step={1} value={form.budget} onChange={(e) => setForm((f) => ({ ...f, budget: e.target.value }))} className={inputClass} />
        </label>
        <div className="flex justify-end">
          <button onClick={save} disabled={!dirty || saving} className={primaryButton}>
            {saving && <Loader2 size={12} className="animate-spin" />} Save changes
          </button>
        </div>
      </div>

      <section className="border-t border-gray-100 pt-4">
        <h3 className="text-xs font-bold mb-2">Invoices for this project ({invoices.length})</h3>
        {invoices.length === 0 ? (
          <p className="text-[11px] text-gray-400">None. Invoices whose “For” field names this project are listed here.</p>
        ) : (
          <ul className="space-y-1.5">
            {invoices.map((i) => (
              <li key={i.invoiceId} className="flex items-center justify-between text-xs">
                <Link href="/billing" className="hover:underline">{i.invoiceNumber ?? i.invoiceId}</Link>
                <span className="flex items-center gap-2">{money(i.amount, i.currency)} <StatusPill status={i.status} /></span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}

function ProjectsContent() {
  const params = useSearchParams();
  const [projects, setProjects] = useState<Project[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("All");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(params?.get("project") ?? null);
  const [creating, setCreating] = useState(false);
  const { flash, view: noticeView } = useNotice();

  const load = useCallback(async () => {
    try {
      const [p, c, i] = await Promise.all([
        fetch("/api/projects", { cache: "no-store" }),
        fetch("/api/clients", { cache: "no-store" }),
        fetch("/api/billing/invoices", { cache: "no-store" }),
      ]);
      if (!p.ok) {
        setLoadError(await apiError(p, "Could not load projects"));
        return;
      }
      setLoadError(null);
      const list: Project[] = (await p.json()).projects ?? [];
      setProjects(list);
      if (c.ok) setClients((await c.json()).data ?? []);
      if (i.ok) setInvoices((await i.json()).invoices ?? []);
      setSelectedId((id) => (id && list.some((x) => x.projectId === id) ? id : list[0]?.projectId ?? null));
    } catch {
      setLoadError("Could not reach the server");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const count = (s: ProjectStatus) => projects.filter((p) => p.status === s).length;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter(
      (p) => (tab === "All" || p.status === tab) && (!q || [p.name, p.clientName, p.type, p.subtitle].some((v) => v?.toLowerCase().includes(q)))
    );
  }, [projects, tab, query]);

  const active = projects.filter((p) => p.status === "Active");
  const overdue = active.filter((p) => p.deadline && Date.parse(p.deadline) < Date.now()).length;
  const selected = projects.find((p) => p.projectId === selectedId) ?? null;
  const selectedInvoices = selected
    ? invoices.filter((i) => i.clientId === selected.clientId && i.projectTitle?.trim().toLowerCase() === selected.name.trim().toLowerCase())
    : [];

  return (
    <div className="space-y-5">
      {noticeView}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#171918] tracking-tight">Projects</h1>
          <p className="text-xs text-[#68717D] mt-0.5">Work you are delivering for clients.</p>
        </div>
        <button onClick={() => setCreating(true)} className={primaryButton}><Plus size={13} /> New project</button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Active projects", value: String(active.length) },
          { label: "Past deadline", value: String(overdue) },
          { label: "Completed", value: String(count("Completed")) },
          { label: "Budget of active projects", value: money(active.reduce((s, p) => s + p.budget, 0)) },
        ].map((k) => (
          <div key={k.label} className="p-4 rounded-xl bg-white border border-[#E7E7E2] shadow-2xs">
            <div className="text-xl font-bold text-[#171918]">{k.value}</div>
            <div className="text-[11px] text-[#68717D]">{k.label}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div role="tablist" aria-label="Project status" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`px-3 h-8 rounded-lg text-xs font-semibold border ${tab === t ? "bg-[#101513] text-white border-[#101513]" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}
            >
              {t} ({t === "All" ? projects.length : count(t)})
            </button>
          ))}
        </div>
        <div className="relative md:w-72">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input aria-label="Search projects" placeholder="Search project or client" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} pl-8`} />
        </div>
      </div>

      {loading ? (
        <div className="py-20 text-center text-xs text-gray-500"><Loader2 className="animate-spin mx-auto mb-2" size={20} />Loading projects…</div>
      ) : loadError ? (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {loadError}. <button onClick={load} className="underline font-semibold">Retry</button>
        </div>
      ) : projects.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200">
          <EmptyState
            icon={<FolderKanban size={18} />}
            title="No projects yet"
            body={clients.length === 0 ? "Projects belong to clients. Convert a lead or add a client first." : "Create a project for one of your clients, or give a project title when converting a lead."}
            action={
              clients.length === 0 ? (
                <Link href="/clients" className={secondaryButton}>Go to clients</Link>
              ) : (
                <button onClick={() => setCreating(true)} className={primaryButton}><Plus size={13} /> New project</button>
              )
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-7 bg-white rounded-xl border border-gray-200 overflow-x-auto">
            {filtered.length === 0 ? (
              <p className="p-8 text-center text-xs text-gray-500">No projects match this view.</p>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-gray-50 text-[11px] text-gray-500 text-left">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Project</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold">Progress</th>
                    <th className="px-4 py-2.5 font-semibold">Deadline</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filtered.map((p) => (
                    <tr key={p.projectId} onClick={() => setSelectedId(p.projectId)} className={`cursor-pointer hover:bg-gray-50 ${selectedId === p.projectId ? "bg-emerald-50/50 dark:bg-emerald-900/25" : ""}`}>
                      <td className="px-4 py-3">
                        <button className="text-left font-bold text-[#101413] hover:underline" onClick={() => setSelectedId(p.projectId)}>{p.name}</button>
                        <div className="text-[11px] text-gray-500">{p.clientName ?? "—"}</div>
                      </td>
                      <td className="px-4 py-3"><StatusPill status={p.status} /></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-20 h-1.5 rounded-full bg-gray-100 overflow-hidden" role="progressbar" aria-valuenow={p.progress} aria-valuemin={0} aria-valuemax={100}>
                            <div className="h-full bg-[#0da66c]" style={{ width: `${p.progress}%` }} />
                          </div>
                          <span className="text-gray-500">{Math.round(p.progress)}%</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-600 whitespace-nowrap">
                        {p.deadline ? (
                          <span className="inline-flex items-center gap-1"><CalendarDays size={11} />{formatDate(p.deadline)}</span>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {selected && (
            <ProjectEditor
              project={selected}
              invoices={selectedInvoices}
              onSaved={() => {
                flash("ok", "Project saved");
                load();
              }}
              onError={(m) => flash("error", m)}
            />
          )}
        </div>
      )}

      <ProjectFormDialog
        open={creating}
        clients={clients}
        onClose={() => setCreating(false)}
        onSaved={(p) => {
          flash("ok", `Project “${p.name}” created`);
          setSelectedId(p.projectId);
          load();
        }}
      />
    </div>
  );
}

export default function ProjectsPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-xs text-gray-400">Loading projects…</div>}>
      <ProjectsContent />
    </Suspense>
  );
}
