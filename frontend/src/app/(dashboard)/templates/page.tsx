"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Layers, Loader2, Pencil, Plus, Rocket, Trash2 } from "lucide-react";
import { bodyError, inputClass, labelClass, money, primaryButton, secondaryButton, type Client } from "@/features/business/model";
import { EmptyState, Modal, useNotice } from "@/features/business/ui";

interface ServicePackage {
  id: string;
  name: string;
  category: string;
  description?: string | null;
  basePrice: number;
  features: string[];
  createdAt?: string;
  updatedAt?: string;
}

type Draft = { name: string; category: string; description: string; basePrice: string; features: string };
const EMPTY: Draft = { name: "", category: "", description: "", basePrice: "", features: "" };
const CATEGORY_SUGGESTIONS = ["Website", "SEO", "Landing page", "E-commerce", "Maintenance", "Branding"];

const toDraft = (p: ServicePackage): Draft => ({
  name: p.name,
  category: p.category,
  description: p.description ?? "",
  basePrice: String(p.basePrice ?? ""),
  features: p.features.join("\n"),
});

/** The agency's own service packages: what it sells, for how much, and what is included. */
export default function ServicePackagesPage() {
  const { flash, view: notice } = useNotice();
  const [packages, setPackages] = useState<ServicePackage[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editing, setEditing] = useState<ServicePackage | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [applying, setApplying] = useState<ServicePackage | null>(null);
  const [apply, setApply] = useState({ clientId: "", projectName: "", deadline: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [p, c] = await Promise.all([fetch("/api/templates", { cache: "no-store" }), fetch("/api/clients", { cache: "no-store" })]);
      const pData = await p.json().catch(() => ({}));
      if (!p.ok) throw new Error(bodyError(pData, "Could not load packages"));
      setPackages(pData.templates ?? []);
      if (c.ok) setClients((await c.json()).data ?? []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load packages");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openEditor = (p: ServicePackage | "new") => {
    setEditing(p);
    setDraft(p === "new" ? EMPTY : toDraft(p));
    setFormError(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError(null);
    const body = {
      name: draft.name,
      category: draft.category,
      ...(draft.description.trim() ? { description: draft.description } : {}),
      basePrice: draft.basePrice === "" ? 0 : Number(draft.basePrice),
      features: draft.features.split("\n").map((f) => f.trim()).filter(Boolean),
    };
    try {
      const isNew = editing === "new";
      const res = await fetch(isNew ? "/api/templates" : `/api/templates/${encodeURIComponent(editing.id)}`, {
        method: isNew ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not save the package"));
      const saved: ServicePackage = data.template;
      setPackages((list) => (isNew ? [saved, ...list] : list.map((x) => (x.id === saved.id ? saved : x))));
      setEditing(null);
      flash("ok", isNew ? "Package created" : "Package saved");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not save the package");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: ServicePackage) => {
    if (!window.confirm(`Delete the package “${p.name}”? Projects already created from it are not affected.`)) return;
    try {
      const res = await fetch(`/api/templates/${encodeURIComponent(p.id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not delete"));
      setPackages((list) => list.filter((x) => x.id !== p.id));
      flash("ok", "Package deleted");
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not delete");
    }
  };

  const startApply = (p: ServicePackage) => {
    setApplying(p);
    setApply({ clientId: clients[0]?.clientId ?? "", projectName: p.name, deadline: "" });
    setFormError(null);
  };

  const submitApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applying) return;
    setBusy(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/templates/${encodeURIComponent(applying.id)}/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientId: apply.clientId,
          ...(apply.projectName.trim() ? { projectName: apply.projectName } : {}),
          ...(apply.deadline ? { deadline: apply.deadline } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not create the project"));
      setApplying(null);
      flash("ok", `Project “${data.project?.name ?? applying.name}” created`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not create the project");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#101413]">Service packages</h1>
          <p className="text-xs text-gray-500 mt-1">What you sell, at what price. Use one to start a project for a client.</p>
        </div>
        <button className={primaryButton} onClick={() => openEditor("new")}>
          <Plus size={14} /> New package
        </button>
      </header>

      {loadError && (
        <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle size={15} /> {loadError}
          <button onClick={load} className="ml-auto underline font-semibold">
            Retry
          </button>
        </p>
      )}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 size={16} className="animate-spin" /> Loading…
        </p>
      ) : packages.length === 0 ? (
        <section aria-label="Packages" className="bg-white rounded-2xl border border-gray-200">
          <EmptyState
            icon={<Layers size={18} />}
            title="No packages yet"
            body="Write down the services you offer, such as a 5-page business website, with a starting price and what is included."
            action={
              <button className={primaryButton} onClick={() => openEditor("new")}>
                <Plus size={14} /> Create your first package
              </button>
            }
          />
        </section>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {packages.map((p) => (
            <section key={p.id} aria-label={p.name} className="bg-white rounded-2xl border border-gray-200 p-5 flex flex-col">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{p.category}</p>
              <h2 className="text-sm font-bold text-[#101413] mt-1">{p.name}</h2>
              <p className="text-lg font-bold text-[#101413] mt-2">
                {p.basePrice > 0 ? `from ${money(p.basePrice, "INR")}` : <span className="text-xs font-semibold text-gray-500">No price set</span>}
              </p>
              {p.description && <p className="text-xs text-gray-600 mt-2">{p.description}</p>}
              {p.features.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-gray-700 list-disc pl-4">
                  {p.features.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              )}
              <div className="mt-auto pt-4 flex flex-wrap gap-2">
                <button className={primaryButton} onClick={() => startApply(p)}>
                  <Rocket size={13} /> Start project
                </button>
                <button className={secondaryButton} onClick={() => openEditor(p)}>
                  <Pencil size={13} /> Edit
                </button>
                <button className={secondaryButton} onClick={() => remove(p)} aria-label={`Delete ${p.name}`}>
                  <Trash2 size={13} />
                </button>
              </div>
            </section>
          ))}
        </div>
      )}

      <Modal title={editing === "new" ? "New package" : "Edit package"} open={editing !== null} onClose={() => setEditing(null)}>
        <form onSubmit={save} className="space-y-3">
          <div>
            <label htmlFor="pkg-name" className={labelClass}>
              Name
            </label>
            <input id="pkg-name" required maxLength={120} className={inputClass} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="pkg-cat" className={labelClass}>
                Category
              </label>
              <input
                id="pkg-cat"
                required
                maxLength={60}
                list="pkg-categories"
                className={inputClass}
                value={draft.category}
                onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              />
              <datalist id="pkg-categories">
                {CATEGORY_SUGGESTIONS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div>
              <label htmlFor="pkg-price" className={labelClass}>
                Starting price (₹)
              </label>
              <input
                id="pkg-price"
                type="number"
                min={0}
                step="1"
                className={inputClass}
                value={draft.basePrice}
                onChange={(e) => setDraft({ ...draft, basePrice: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label htmlFor="pkg-desc" className={labelClass}>
              Description
            </label>
            <textarea
              id="pkg-desc"
              rows={2}
              maxLength={1000}
              className={`${inputClass} h-auto py-2`}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor="pkg-features" className={labelClass}>
              What is included (one per line)
            </label>
            <textarea
              id="pkg-features"
              rows={4}
              className={`${inputClass} h-auto py-2`}
              value={draft.features}
              onChange={(e) => setDraft({ ...draft, features: e.target.value })}
            />
          </div>
          {formError && (
            <p role="alert" className="text-xs text-red-700 flex items-center gap-1.5">
              <AlertCircle size={13} /> {formError}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={secondaryButton} onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button type="submit" className={primaryButton} disabled={busy}>
              {busy && <Loader2 size={13} className="animate-spin" />} Save package
            </button>
          </div>
        </form>
      </Modal>

      <Modal title={applying ? `Start a project from “${applying.name}”` : "Start project"} open={applying !== null} onClose={() => setApplying(null)}>
        {clients.length === 0 ? (
          <p className="text-xs text-gray-600">
            Projects belong to clients. <Link href="/clients" className="font-semibold underline">Add a client</Link> or convert a lead first.
          </p>
        ) : (
          <form onSubmit={submitApply} className="space-y-3">
            <div>
              <label htmlFor="ap-client" className={labelClass}>
                Client
              </label>
              <select id="ap-client" required className={inputClass} value={apply.clientId} onChange={(e) => setApply({ ...apply, clientId: e.target.value })}>
                {clients.map((c) => (
                  <option key={c.clientId} value={c.clientId}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ap-name" className={labelClass}>
                Project name
              </label>
              <input id="ap-name" maxLength={200} className={inputClass} value={apply.projectName} onChange={(e) => setApply({ ...apply, projectName: e.target.value })} />
            </div>
            <div>
              <label htmlFor="ap-deadline" className={labelClass}>
                Deadline (optional)
              </label>
              <input id="ap-deadline" type="date" className={inputClass} value={apply.deadline} onChange={(e) => setApply({ ...apply, deadline: e.target.value })} />
            </div>
            <p className="text-[11px] text-gray-500">The project budget starts at the package price; you can change it on the project.</p>
            {formError && (
              <p role="alert" className="text-xs text-red-700 flex items-center gap-1.5">
                <AlertCircle size={13} /> {formError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className={secondaryButton} onClick={() => setApplying(null)}>
                Cancel
              </button>
              <button type="submit" className={primaryButton} disabled={busy || !apply.clientId}>
                {busy && <Loader2 size={13} className="animate-spin" />} Create project
              </button>
            </div>
          </form>
        )}
      </Modal>

      {notice}
    </div>
  );
}
