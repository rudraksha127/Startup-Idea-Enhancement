"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
import { Modal } from "./ui";
import {
  apiError,
  compact,
  inputClass,
  labelClass,
  primaryButton,
  secondaryButton,
  type Client,
  type Invoice,
  type Project,
} from "./model";

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className={labelClass}>{label}</span>
      {children}
      {hint && <span className="block text-[10px] text-gray-400 mt-0.5">{hint}</span>}
    </label>
  );
}

function Actions({ busy, onCancel, submit }: { busy: boolean; onCancel: () => void; submit: string }) {
  return (
    <div className="flex justify-end gap-2 pt-2">
      <button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button>
      <button type="submit" disabled={busy} className={primaryButton}>
        {busy && <Loader2 size={12} className="animate-spin" />} {submit}
      </button>
    </div>
  );
}

function ErrorLine({ text }: { text: string | null }) {
  return text ? <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2">{text}</p> : null;
}

/** Create a client, or edit an existing one's contact details. Empty fields are not stored. */
export function ClientFormDialog({
  open,
  onClose,
  client,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  client?: Client | null;
  onSaved: (c: Client) => void;
}) {
  const blank = { name: "", contactPerson: "", email: "", phone: "", domain: "", type: "", location: "", totalValue: "" };
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      client
        ? {
            name: client.name,
            contactPerson: client.contactPerson ?? "",
            email: client.email ?? "",
            phone: client.phone ?? "",
            domain: client.domain ?? "",
            type: client.type ?? "",
            location: client.location ?? "",
            totalValue: "",
          }
        : blank
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, client]);

  const set = (k: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { totalValue, ...fields } = form;
    const body = client
      ? { ...fields, email: fields.email || undefined } // edit: cleared text fields are cleared; email must be valid or omitted
      : compact({ ...fields, totalValue: totalValue ? Number(totalValue) : undefined });
    try {
      const res = await fetch(client ? `/api/clients/${encodeURIComponent(client.clientId)}` : "/api/clients", {
        method: client ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(await apiError(res, client ? "Could not save the client" : "Could not create the client"));
        return;
      }
      onSaved((await res.json()).data);
      onClose();
    } catch {
      setError("Could not reach the server");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={client ? `Edit ${client.name}` : "Add client"} open={open} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Business name *">
          <input required maxLength={200} value={form.name} onChange={set("name")} className={inputClass} />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Contact person"><input maxLength={120} value={form.contactPerson} onChange={set("contactPerson")} className={inputClass} /></Field>
          <Field label="Email"><input type="email" maxLength={254} value={form.email} onChange={set("email")} className={inputClass} /></Field>
          <Field label="Phone"><input type="tel" maxLength={40} value={form.phone} onChange={set("phone")} className={inputClass} /></Field>
          <Field label="Website domain"><input maxLength={253} placeholder="example.in" value={form.domain} onChange={set("domain")} className={inputClass} /></Field>
          <Field label="Business type"><input maxLength={100} placeholder="e.g. Dental clinic" value={form.type} onChange={set("type")} className={inputClass} /></Field>
          <Field label="City / location"><input maxLength={200} value={form.location} onChange={set("location")} className={inputClass} /></Field>
        </div>
        {!client && (
          <Field label="Deal value (₹)" hint="Agreed value of the work, if known. Leave empty for 0.">
            <input type="number" min={0} step={1} value={form.totalValue} onChange={set("totalValue")} className={inputClass} />
          </Field>
        )}
        <ErrorLine text={error} />
        <Actions busy={busy} onCancel={onClose} submit={client ? "Save" : "Add client"} />
      </form>
    </Modal>
  );
}

/** Create a project for one of the organization's clients. */
export function ProjectFormDialog({
  open,
  onClose,
  clients,
  defaultClientId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  clients: Client[];
  defaultClientId?: string;
  onSaved: (p: Project) => void;
}) {
  const [form, setForm] = useState({ clientId: "", name: "", subtitle: "", type: "", budget: "", deadline: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setForm({ clientId: defaultClientId ?? "", name: "", subtitle: "", type: "", budget: "", deadline: "" });
    }
  }, [open, defaultClientId]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const usable = clients.filter((c) => c.status !== "Archived");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(compact({ ...form, budget: form.budget ? Number(form.budget) : undefined })),
      });
      if (!res.ok) {
        setError(await apiError(res, "Could not create the project"));
        return;
      }
      onSaved((await res.json()).project);
      onClose();
    } catch {
      setError("Could not reach the server");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="New project" open={open} onClose={onClose}>
      {usable.length === 0 ? (
        <p className="text-xs text-gray-600">Add a client first: every project belongs to a client.</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <Field label="Client *">
            <select required value={form.clientId} onChange={set("clientId")} className={inputClass}>
              <option value="">Choose a client…</option>
              {usable.map((c) => (
                <option key={c.clientId} value={c.clientId}>{c.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Project name *"><input required maxLength={200} value={form.name} onChange={set("name")} className={inputClass} /></Field>
          <Field label="Scope / description"><input maxLength={300} value={form.subtitle} onChange={set("subtitle")} className={inputClass} /></Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Type"><input maxLength={100} placeholder="e.g. Website" value={form.type} onChange={set("type")} className={inputClass} /></Field>
            <Field label="Budget (₹)"><input type="number" min={0} step={1} value={form.budget} onChange={set("budget")} className={inputClass} /></Field>
            <Field label="Deadline"><input type="date" value={form.deadline} onChange={set("deadline")} className={inputClass} /></Field>
          </div>
          <ErrorLine text={error} />
          <Actions busy={busy} onCancel={onClose} submit="Create project" />
        </form>
      )}
    </Modal>
  );
}

/** Raise an invoice for a client. It starts as a Draft unless "Send as pending" is chosen. */
export function InvoiceFormDialog({
  open,
  onClose,
  clients,
  projects,
  defaultClientId,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  clients: Client[];
  projects: Project[];
  defaultClientId?: string;
  onSaved: (i: Invoice) => void;
}) {
  const [form, setForm] = useState({ clientId: "", projectTitle: "", amount: "", currency: "INR", dueDate: "", paymentMethod: "", status: "Draft" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      setForm({ clientId: defaultClientId ?? "", projectTitle: "", amount: "", currency: "INR", dueDate: "", paymentMethod: "", status: "Draft" });
    }
  }, [open, defaultClientId]);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  const usable = clients.filter((c) => c.status !== "Archived");
  const clientProjects = projects.filter((p) => p.clientId === form.clientId);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(compact({ ...form, amount: Number(form.amount) })),
      });
      if (!res.ok) {
        setError(await apiError(res, "Could not create the invoice"));
        return;
      }
      onSaved((await res.json()).invoice);
      onClose();
    } catch {
      setError("Could not reach the server");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="New invoice" open={open} onClose={onClose}>
      {usable.length === 0 ? (
        <p className="text-xs text-gray-600">Add a client first: every invoice is raised against a client.</p>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <Field label="Client *">
            <select required value={form.clientId} onChange={set("clientId")} className={inputClass}>
              <option value="">Choose a client…</option>
              {usable.map((c) => (
                <option key={c.clientId} value={c.clientId}>{c.name}</option>
              ))}
            </select>
          </Field>
          <Field label="For (project or description)">
            <input list="invoice-projects" maxLength={200} value={form.projectTitle} onChange={set("projectTitle")} className={inputClass} />
            <datalist id="invoice-projects">
              {clientProjects.map((p) => (
                <option key={p.projectId} value={p.name} />
              ))}
            </datalist>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Amount *"><input required type="number" min={1} step="0.01" value={form.amount} onChange={set("amount")} className={inputClass} /></Field>
            <Field label="Currency">
              <select value={form.currency} onChange={set("currency")} className={inputClass}>
                {["INR", "USD", "EUR", "GBP"].map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Due date"><input type="date" value={form.dueDate} onChange={set("dueDate")} className={inputClass} /></Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Payment method"><input maxLength={60} placeholder="e.g. UPI, bank transfer" value={form.paymentMethod} onChange={set("paymentMethod")} className={inputClass} /></Field>
            <Field label="Status" hint="Draft until you send it to the client.">
              <select value={form.status} onChange={set("status")} className={inputClass}>
                <option value="Draft">Draft</option>
                <option value="Pending">Pending (sent)</option>
              </select>
            </Field>
          </div>
          <ErrorLine text={error} />
          <Actions busy={busy} onCancel={onClose} submit="Create invoice" />
        </form>
      )}
    </Modal>
  );
}
