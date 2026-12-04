"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Download, Search, Users, Loader2, Pencil, FolderPlus, Receipt, Mail, Phone, Globe, MapPin, User } from "lucide-react";
import {
  apiError,
  formatDate,
  money,
  StatusPill,
  CLIENT_STATUSES,
  inputClass,
  primaryButton,
  secondaryButton,
  type Client,
  type ClientStatus,
  type Invoice,
  type Project,
} from "@/features/business/model";
import { EmptyState, useNotice } from "@/features/business/ui";
import { ClientFormDialog, InvoiceFormDialog, ProjectFormDialog } from "@/features/business/dialogs";
import { downloadCsv } from "@/features/business/csv";

const TABS = ["All", ...CLIENT_STATUSES] as const;

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("All");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"add" | "edit" | "project" | "invoice" | null>(null);
  const { flash, view: noticeView } = useNotice();

  const load = useCallback(async () => {
    try {
      const [c, p, i] = await Promise.all([
        fetch("/api/clients", { cache: "no-store" }),
        fetch("/api/projects", { cache: "no-store" }),
        fetch("/api/billing/invoices", { cache: "no-store" }),
      ]);
      if (!c.ok) {
        setLoadError(await apiError(c, "Could not load clients"));
        return;
      }
      setLoadError(null);
      const list: Client[] = (await c.json()).data ?? [];
      setClients(list);
      if (p.ok) setProjects((await p.json()).projects ?? []);
      if (i.ok) setInvoices((await i.json()).invoices ?? []);
      setSelectedId((id) => (id && list.some((x) => x.clientId === id) ? id : list[0]?.clientId ?? null));
    } catch {
      setLoadError("Could not reach the server");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const by = (s: ClientStatus) => clients.filter((c) => c.status === s).length;
    return { All: clients.length, Onboarding: by("Onboarding"), Active: by("Active"), Completed: by("Completed"), Archived: by("Archived") };
  }, [clients]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return clients.filter(
      (c) =>
        (tab === "All" ? c.status !== "Archived" || false : c.status === tab) &&
        (!q || [c.name, c.contactPerson, c.email, c.domain, c.location].some((v) => v?.toLowerCase().includes(q)))
    );
  }, [clients, tab, query]);

  const selected = clients.find((c) => c.clientId === selectedId) ?? null;
  const selectedProjects = projects.filter((p) => p.clientId === selectedId);
  const selectedInvoices = invoices.filter((i) => i.clientId === selectedId);
  const paidTotal = selectedInvoices.filter((i) => i.status === "Paid").reduce((s, i) => s + i.amount, 0);
  const outstanding = selectedInvoices.filter((i) => i.status === "Pending" || i.status === "Overdue").reduce((s, i) => s + i.amount, 0);
  const dealTotal = clients.filter((c) => c.status !== "Archived").reduce((s, c) => s + (c.totalValue || 0), 0);

  const setStatus = async (client: Client, status: ClientStatus) => {
    if (status === "Archived" && !window.confirm(`Archive “${client.name}”? It will be hidden from the active list; its projects and invoices stay.`)) return;
    const res = await fetch(`/api/clients/${encodeURIComponent(client.clientId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      flash("error", await apiError(res, "Could not change the status"));
      return;
    }
    flash("ok", `${client.name} is now ${status}`);
    load();
  };

  const exportCsv = () =>
    downloadCsv(
      `clients-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Name", "Status", "Contact", "Email", "Phone", "Domain", "Type", "Location", "Deal value", "Projects", "Added"],
      filtered.map((c) => [c.name, c.status, c.contactPerson, c.email, c.phone, c.domain, c.type, c.location, c.totalValue, c.projectsCount, c.createdAt.slice(0, 10)])
    );

  return (
    <div className="space-y-5">
      {noticeView}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#171918] tracking-tight">Clients</h1>
          <p className="text-xs text-[#68717D] mt-0.5">Businesses you work for. Converted leads appear here automatically.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={exportCsv} disabled={filtered.length === 0} className={secondaryButton}>
            <Download size={12} /> Export CSV
          </button>
          <button onClick={() => setDialog("add")} className={primaryButton}>
            <Plus size={13} /> Add client
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Clients (not archived)", value: String(clients.length - counts.Archived) },
          { label: "Active", value: String(counts.Active) },
          { label: "Onboarding", value: String(counts.Onboarding) },
          { label: "Recorded deal value", value: money(dealTotal) },
        ].map((k) => (
          <div key={k.label} className="p-4 rounded-xl bg-white border border-[#E7E7E2] shadow-2xs">
            <div className="text-xl font-bold text-[#171918]">{k.value}</div>
            <div className="text-[11px] text-[#68717D]">{k.label}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div role="tablist" aria-label="Client status" className="flex flex-wrap gap-1">
          {TABS.map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`px-3 h-8 rounded-lg text-xs font-semibold border ${tab === t ? "bg-[#101513] text-white border-[#101513]" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}
            >
              {t === "All" ? "Current" : t} ({t === "All" ? clients.length - counts.Archived : counts[t]})
            </button>
          ))}
        </div>
        <div className="relative md:w-72">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            aria-label="Search clients"
            placeholder="Search name, contact, email, domain"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={`${inputClass} pl-8`}
          />
        </div>
      </div>

      {loading ? (
        <div className="py-20 text-center text-xs text-gray-500"><Loader2 className="animate-spin mx-auto mb-2" size={20} />Loading clients…</div>
      ) : loadError ? (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {loadError}. <button onClick={load} className="underline font-semibold">Retry</button>
        </div>
      ) : clients.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200">
          <EmptyState
            icon={<Users size={18} />}
            title="No clients yet"
            body="Convert a lead at Meeting or later, or add a client you already work with."
            action={
              <div className="flex gap-2 justify-center">
                <Link href="/leads" className={secondaryButton}>Go to leads</Link>
                <button onClick={() => setDialog("add")} className={primaryButton}><Plus size={13} /> Add client</button>
              </div>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-7 bg-white rounded-xl border border-gray-200 overflow-x-auto">
            {filtered.length === 0 ? (
              <p className="p-8 text-center text-xs text-gray-500">No clients match this view.</p>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-gray-50 text-[11px] text-gray-500 text-left">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Client</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Deal value</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Projects</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filtered.map((c) => (
                    <tr
                      key={c.clientId}
                      onClick={() => setSelectedId(c.clientId)}
                      className={`cursor-pointer hover:bg-gray-50 ${selectedId === c.clientId ? "bg-emerald-50/50 dark:bg-emerald-900/25" : ""}`}
                    >
                      <td className="px-4 py-3">
                        <button className="text-left font-bold text-[#101413] hover:underline" onClick={() => setSelectedId(c.clientId)}>
                          {c.name}
                        </button>
                        <div className="text-[11px] text-gray-500">{[c.type, c.location].filter(Boolean).join(" · ") || c.domain || "—"}</div>
                      </td>
                      <td className="px-4 py-3"><StatusPill status={c.status} /></td>
                      <td className="px-4 py-3 text-right font-semibold">{money(c.totalValue)}</td>
                      <td className="px-4 py-3 text-right">{c.projectsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {selected && (
            <section aria-label="Client details" className="xl:col-span-5 bg-white rounded-xl border border-gray-200 p-5 space-y-4 xl:sticky xl:top-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-lg font-bold text-[#101413] break-words">{selected.name}</h2>
                  <p className="text-[11px] text-gray-500">Client since {formatDate(selected.createdAt)}</p>
                </div>
                <button onClick={() => setDialog("edit")} className={secondaryButton}><Pencil size={12} /> Edit</button>
              </div>

              <label className="flex items-center gap-2 text-xs">
                <span className="text-gray-500">Status</span>
                <select
                  value={selected.status}
                  onChange={(e) => setStatus(selected, e.target.value as ClientStatus)}
                  className="h-8 px-2 rounded-lg border border-gray-300 text-xs bg-white text-[#101413]"
                >
                  {CLIENT_STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </label>

              <dl className="grid grid-cols-1 gap-2 text-xs">
                {[
                  { icon: <User size={12} />, value: selected.contactPerson },
                  { icon: <Mail size={12} />, value: selected.email, href: selected.email ? `mailto:${selected.email}` : undefined },
                  { icon: <Phone size={12} />, value: selected.phone, href: selected.phone ? `tel:${selected.phone}` : undefined },
                  { icon: <Globe size={12} />, value: selected.domain, href: selected.domain ? `https://${selected.domain.replace(/^https?:\/\//, "")}` : undefined },
                  { icon: <MapPin size={12} />, value: selected.location },
                ].map((row, i) => (
                  <div key={i} className="flex items-center gap-2 text-gray-700">
                    <span className="text-gray-400">{row.icon}</span>
                    {row.value ? (
                      row.href ? <a href={row.href} target={row.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className="hover:underline break-all">{row.value}</a> : <span className="break-words">{row.value}</span>
                    ) : (
                      <span className="text-gray-400">Not recorded</span>
                    )}
                  </div>
                ))}
              </dl>

              <div className="grid grid-cols-3 gap-2 text-center">
                {[
                  { label: "Deal value", value: money(selected.totalValue) },
                  { label: "Paid", value: money(paidTotal) },
                  { label: "Outstanding", value: money(outstanding) },
                ].map((k) => (
                  <div key={k.label} className="p-2 rounded-lg bg-gray-50 border border-gray-100">
                    <div className="text-sm font-bold">{k.value}</div>
                    <div className="text-[10px] text-gray-500">{k.label}</div>
                  </div>
                ))}
              </div>

              <section>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold">Projects ({selectedProjects.length})</h3>
                  <button onClick={() => setDialog("project")} className="text-[11px] font-semibold text-[#0b8c5b] inline-flex items-center gap-1 hover:underline">
                    <FolderPlus size={12} /> New project
                  </button>
                </div>
                {selectedProjects.length === 0 ? (
                  <p className="text-[11px] text-gray-400">No projects for this client.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {selectedProjects.map((p) => (
                      <li key={p.projectId} className="flex items-center justify-between gap-2 text-xs">
                        <Link href={`/projects?project=${encodeURIComponent(p.projectId)}`} className="truncate font-semibold hover:underline">{p.name}</Link>
                        <span className="flex items-center gap-2 shrink-0 text-gray-500">{Math.round(p.progress)}% <StatusPill status={p.status} /></span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold">Invoices ({selectedInvoices.length})</h3>
                  <button onClick={() => setDialog("invoice")} className="text-[11px] font-semibold text-[#0b8c5b] inline-flex items-center gap-1 hover:underline">
                    <Receipt size={12} /> New invoice
                  </button>
                </div>
                {selectedInvoices.length === 0 ? (
                  <p className="text-[11px] text-gray-400">No invoices for this client.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {selectedInvoices.slice(0, 6).map((i) => (
                      <li key={i.invoiceId} className="flex items-center justify-between gap-2 text-xs">
                        <Link href="/billing" className="truncate hover:underline">{i.invoiceNumber ?? i.invoiceId}</Link>
                        <span className="flex items-center gap-2 shrink-0">{money(i.amount, i.currency)} <StatusPill status={i.status} /></span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </section>
          )}
        </div>
      )}

      <ClientFormDialog
        open={dialog === "add" || dialog === "edit"}
        client={dialog === "edit" ? selected : null}
        onClose={() => setDialog(null)}
        onSaved={(c) => {
          flash("ok", dialog === "edit" ? "Client saved" : `${c.name} added`);
          setSelectedId(c.clientId);
          load();
        }}
      />
      <ProjectFormDialog
        open={dialog === "project"}
        clients={clients}
        defaultClientId={selectedId ?? undefined}
        onClose={() => setDialog(null)}
        onSaved={(p) => {
          flash("ok", `Project “${p.name}” created`);
          load();
        }}
      />
      <InvoiceFormDialog
        open={dialog === "invoice"}
        clients={clients}
        projects={projects}
        defaultClientId={selectedId ?? undefined}
        onClose={() => setDialog(null)}
        onSaved={(i) => {
          flash("ok", `Invoice ${i.invoiceNumber ?? ""} created`);
          load();
        }}
      />
    </div>
  );
}
