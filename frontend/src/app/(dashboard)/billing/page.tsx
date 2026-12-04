"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, Download, Search, Loader2, Receipt, AlertTriangle } from "lucide-react";
import {
  apiError,
  formatDate,
  money,
  StatusPill,
  INVOICE_STATUSES,
  INVOICE_NEXT,
  inputClass,
  primaryButton,
  secondaryButton,
  type Client,
  type Invoice,
  type InvoiceStatus,
  type Project,
} from "@/features/business/model";
import { EmptyState, useNotice } from "@/features/business/ui";
import { InvoiceFormDialog } from "@/features/business/dialogs";
import { downloadCsv } from "@/features/business/csv";

const TABS = ["All", ...INVOICE_STATUSES] as const;

const ACTION_LABEL: Record<InvoiceStatus, string> = {
  Pending: "Mark sent",
  Paid: "Mark paid",
  Overdue: "Mark overdue",
  Cancelled: "Cancel",
  Draft: "Draft",
};

const isPastDue = (i: Invoice) => i.status === "Pending" && !!i.dueDate && Date.parse(i.dueDate) < Date.now();

/** Sums per currency, so ₹ and $ are never added together. */
function totals(list: Invoice[]): string {
  const by = new Map<string, number>();
  for (const i of list) by.set(i.currency, (by.get(i.currency) ?? 0) + i.amount);
  if (by.size === 0) return money(0);
  return [...by.entries()].map(([c, n]) => money(n, c)).join(" + ");
}

export default function BillingPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]>("All");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { flash, view: noticeView } = useNotice();

  const load = useCallback(async () => {
    try {
      const [i, c, p] = await Promise.all([
        fetch("/api/billing/invoices", { cache: "no-store" }),
        fetch("/api/clients", { cache: "no-store" }),
        fetch("/api/projects", { cache: "no-store" }),
      ]);
      if (!i.ok) {
        setLoadError(await apiError(i, "Could not load invoices"));
        return;
      }
      setLoadError(null);
      setInvoices((await i.json()).invoices ?? []);
      if (c.ok) setClients((await c.json()).data ?? []);
      if (p.ok) setProjects((await p.json()).projects ?? []);
    } catch {
      setLoadError("Could not reach the server");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const move = async (inv: Invoice, status: InvoiceStatus) => {
    const label = inv.invoiceNumber ?? inv.invoiceId;
    if (status === "Paid" && !window.confirm(`Record ${money(inv.amount, inv.currency)} from ${inv.clientName ?? "this client"} as received for ${label}? Paid invoices cannot be changed afterwards.`)) return;
    if (status === "Cancelled" && !window.confirm(`Cancel ${label}? A cancelled invoice cannot be reopened.`)) return;
    setBusyId(inv.invoiceId);
    try {
      const res = await fetch(`/api/billing/invoices/${encodeURIComponent(inv.invoiceId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        flash("error", await apiError(res, "Could not update the invoice"));
        return;
      }
      flash("ok", `${label}: ${status}`);
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const live = invoices.filter((i) => i.status !== "Cancelled" && i.status !== "Draft");
  const paid = invoices.filter((i) => i.status === "Paid");
  const open = invoices.filter((i) => i.status === "Pending" || i.status === "Overdue");
  const lateCount = invoices.filter((i) => i.status === "Overdue" || isPastDue(i)).length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter(
      (i) =>
        (tab === "All" || i.status === tab) &&
        (!q || [i.invoiceNumber, i.clientName, i.projectTitle].some((v) => v?.toLowerCase().includes(q)))
    );
  }, [invoices, tab, query]);

  const dueSoon = open
    .filter((i) => i.dueDate)
    .sort((a, b) => Date.parse(a.dueDate!) - Date.parse(b.dueDate!))
    .slice(0, 5);

  const topClients = useMemo(() => {
    const by = new Map<string, { name: string; amount: number; currency: string }>();
    for (const i of paid) {
      const key = `${i.clientId}:${i.currency}`;
      const cur = by.get(key) ?? { name: i.clientName ?? i.clientId, amount: 0, currency: i.currency };
      cur.amount += i.amount;
      by.set(key, cur);
    }
    return [...by.values()].sort((a, b) => b.amount - a.amount).slice(0, 5);
  }, [paid]);

  const exportCsv = () =>
    downloadCsv(
      `invoices-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Number", "Client", "For", "Amount", "Currency", "Status", "Issued", "Due", "Paid on", "Payment method"],
      filtered.map((i) => [i.invoiceNumber, i.clientName, i.projectTitle, i.amount, i.currency, i.status, i.createdAt.slice(0, 10), i.dueDate?.slice(0, 10), i.paidAt?.slice(0, 10), i.paymentMethod])
    );

  return (
    <div className="space-y-5">
      {noticeView}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#171918] tracking-tight">Billing</h1>
          <p className="text-xs text-[#68717D] mt-0.5">
            Invoices you raise and the payments you record. Online payment links are not available yet.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={exportCsv} disabled={filtered.length === 0} className={secondaryButton}><Download size={12} /> Export CSV</button>
          <button onClick={() => setCreating(true)} className={primaryButton}><Plus size={13} /> New invoice</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: "Billed (sent, excl. drafts & cancelled)", value: totals(live) },
          { label: "Received", value: totals(paid) },
          { label: "Outstanding", value: totals(open) },
          { label: "Late (overdue or past due date)", value: String(lateCount) },
        ].map((k) => (
          <div key={k.label} className="p-4 rounded-xl bg-white border border-[#E7E7E2] shadow-2xs">
            <div className="text-xl font-bold text-[#171918] break-words">{k.value}</div>
            <div className="text-[11px] text-[#68717D]">{k.label}</div>
          </div>
        ))}
      </div>

      {loading ? (
        <div className="py-20 text-center text-xs text-gray-500"><Loader2 className="animate-spin mx-auto mb-2" size={20} />Loading invoices…</div>
      ) : loadError ? (
        <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
          {loadError}. <button onClick={load} className="underline font-semibold">Retry</button>
        </div>
      ) : invoices.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200">
          <EmptyState
            icon={<Receipt size={18} />}
            title="No invoices yet"
            body={clients.length === 0 ? "Invoices are raised against clients. Convert a lead or add a client first." : "Create an invoice for one of your clients. It starts as a draft."}
            action={
              clients.length === 0 ? (
                <Link href="/clients" className={secondaryButton}>Go to clients</Link>
              ) : (
                <button onClick={() => setCreating(true)} className={primaryButton}><Plus size={13} /> New invoice</button>
              )
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <div className="xl:col-span-8 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div role="tablist" aria-label="Invoice status" className="flex flex-wrap gap-1">
                {TABS.map((t) => (
                  <button
                    key={t}
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => setTab(t)}
                    className={`px-3 h-8 rounded-lg text-xs font-semibold border ${tab === t ? "bg-[#101513] text-white border-[#101513]" : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"}`}
                  >
                    {t} ({t === "All" ? invoices.length : invoices.filter((i) => i.status === t).length})
                  </button>
                ))}
              </div>
              <div className="relative md:w-60">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input aria-label="Search invoices" placeholder="Number, client, project" value={query} onChange={(e) => setQuery(e.target.value)} className={`${inputClass} pl-8`} />
              </div>
            </div>
            <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
              {filtered.length === 0 ? (
                <p className="p-8 text-center text-xs text-gray-500">No invoices match this view.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead className="bg-gray-50 text-[11px] text-gray-500 text-left">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Invoice</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Amount</th>
                      <th className="px-4 py-2.5 font-semibold">Status</th>
                      <th className="px-4 py-2.5 font-semibold">Due</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {filtered.map((i) => (
                      <tr key={i.invoiceId} className="align-top">
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#101413]">{i.invoiceNumber ?? i.invoiceId}</div>
                          <div className="text-[11px] text-gray-500">{[i.clientName, i.projectTitle].filter(Boolean).join(" · ")}</div>
                          <div className="text-[10px] text-gray-400">Issued {formatDate(i.createdAt)}{i.paidAt ? ` · paid ${formatDate(i.paidAt)}` : ""}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">{money(i.amount, i.currency)}</td>
                        <td className="px-4 py-3"><StatusPill status={i.status} /></td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {i.dueDate ? (
                            <span className={isPastDue(i) ? "text-red-700 font-semibold inline-flex items-center gap-1" : "text-gray-600"}>
                              {isPastDue(i) && <AlertTriangle size={11} />}
                              {formatDate(i.dueDate)}
                            </span>
                          ) : (
                            <span className="text-gray-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap justify-end gap-1">
                            {INVOICE_NEXT[i.status].map((next) => (
                              <button
                                key={next}
                                disabled={busyId === i.invoiceId}
                                onClick={() => move(i, next)}
                                className={`h-7 px-2 rounded-md border text-[11px] font-semibold disabled:opacity-50 ${
                                  next === "Paid"
                                    ? "border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                                    : next === "Cancelled"
                                      ? "border-gray-200 text-gray-500 hover:text-red-700 hover:border-red-200"
                                      : "border-gray-300 text-gray-700 hover:bg-gray-50"
                                }`}
                              >
                                {ACTION_LABEL[next]}
                              </button>
                            ))}
                            {INVOICE_NEXT[i.status].length === 0 && <span className="text-[11px] text-gray-400">Final</span>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="xl:col-span-4 space-y-5">
            <section className="bg-white rounded-xl border border-gray-200 p-4">
              <h2 className="text-xs font-bold mb-2">Next due</h2>
              {dueSoon.length === 0 ? (
                <p className="text-[11px] text-gray-400">No open invoices with a due date.</p>
              ) : (
                <ul className="space-y-2">
                  {dueSoon.map((i) => (
                    <li key={i.invoiceId} className="flex items-center justify-between text-xs gap-2">
                      <span className="truncate">{i.clientName ?? i.invoiceNumber}</span>
                      <span className={`shrink-0 ${isPastDue(i) || i.status === "Overdue" ? "text-red-700 font-semibold" : "text-gray-600"}`}>
                        {money(i.amount, i.currency)} · {formatDate(i.dueDate)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="bg-white rounded-xl border border-gray-200 p-4">
              <h2 className="text-xs font-bold mb-2">Clients by money received</h2>
              {topClients.length === 0 ? (
                <p className="text-[11px] text-gray-400">No payments recorded yet.</p>
              ) : (
                <ul className="space-y-2">
                  {topClients.map((c) => (
                    <li key={`${c.name}:${c.currency}`} className="flex items-center justify-between text-xs gap-2">
                      <span className="truncate">{c.name}</span>
                      <span className="font-semibold shrink-0">{money(c.amount, c.currency)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      <InvoiceFormDialog
        open={creating}
        clients={clients}
        projects={projects}
        onClose={() => setCreating(false)}
        onSaved={(i) => {
          flash("ok", `Invoice ${i.invoiceNumber ?? ""} created as ${i.status}`);
          load();
        }}
      />
    </div>
  );
}
