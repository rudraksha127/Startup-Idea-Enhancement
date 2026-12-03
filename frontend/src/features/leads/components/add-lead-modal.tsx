"use client";

import { useState } from "react";
import Link from "next/link";
import { X, Loader2 } from "lucide-react";

interface AddLeadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLeadCreated: () => void;
}

const EMPTY = { businessName: "", contactName: "", email: "", phone: "", website: "", category: "", city: "", address: "" };

/** Manual lead entry. Only what you type is saved; duplicates are refused by the API. */
export function AddLeadModal({ isOpen, onClose, onLeadCreated }: AddLeadModalProps) {
  const [form, setForm] = useState(EMPTY);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicateOf, setDuplicateOf] = useState<string | null>(null);

  if (!isOpen) return null;

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const close = () => {
    setForm(EMPTY);
    setError(null);
    setDuplicateOf(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setDuplicateOf(null);
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim() !== ""));
    try {
      const res = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, source: "Manual Entry" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 409 && typeof data.duplicateOf === "string") setDuplicateOf(data.duplicateOf);
        setError(
          typeof data.error === "string"
            ? data.error
            : res.status === 400
              ? "Check the fields: the business name is required and the email must be valid."
              : "Could not save the lead"
        );
        return;
      }
      onLeadCreated();
      close();
    } catch {
      setError("Network error: the lead was not saved");
    } finally {
      setLoading(false);
    }
  };

  const input = "w-full px-3 py-1.5 rounded-lg border border-gray-300 focus:outline-none focus:ring-1 focus:ring-[#0d251f]";

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="add-lead-title" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="relative w-full max-w-lg rounded-2xl bg-white border border-[#161f1b]/15 p-6 shadow-2xl text-[#101413] max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
          <h3 id="add-lead-title" className="font-serif text-xl font-bold">Add lead</h3>
          <button onClick={close} aria-label="Close" className="p-1 rounded-lg text-gray-400 hover:text-black hover:bg-black/5">
            <X size={18} />
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-4 p-2.5 rounded-lg bg-red-50 text-red-700 text-xs">
            {error}
            {duplicateOf && (
              <>
                {" "}
                <Link href={`/leads/${encodeURIComponent(duplicateOf)}`} className="font-bold underline" onClick={close}>
                  Open the existing lead
                </Link>
              </>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label htmlFor="lead-business" className="block font-semibold mb-1">Business name *</label>
            <input id="lead-business" required maxLength={200} value={form.businessName} onChange={set("businessName")} className={input} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="lead-contact" className="block font-semibold mb-1">Contact person</label>
              <input id="lead-contact" maxLength={120} value={form.contactName} onChange={set("contactName")} className={input} />
            </div>
            <div>
              <label htmlFor="lead-category" className="block font-semibold mb-1">Category</label>
              <input id="lead-category" maxLength={100} value={form.category} onChange={set("category")} placeholder="e.g. Dental clinic" className={input} />
            </div>
            <div>
              <label htmlFor="lead-email" className="block font-semibold mb-1">Email</label>
              <input id="lead-email" type="email" maxLength={254} value={form.email} onChange={set("email")} className={input} />
            </div>
            <div>
              <label htmlFor="lead-phone" className="block font-semibold mb-1">Phone / WhatsApp</label>
              <input id="lead-phone" type="tel" maxLength={40} value={form.phone} onChange={set("phone")} className={input} />
            </div>
            <div>
              <label htmlFor="lead-website" className="block font-semibold mb-1">Website</label>
              <input id="lead-website" maxLength={500} value={form.website} onChange={set("website")} placeholder="example.com" className={input} />
            </div>
            <div>
              <label htmlFor="lead-city" className="block font-semibold mb-1">City</label>
              <input id="lead-city" maxLength={100} value={form.city} onChange={set("city")} className={input} />
            </div>
          </div>
          <div>
            <label htmlFor="lead-address" className="block font-semibold mb-1">Address</label>
            <input id="lead-address" maxLength={300} value={form.address} onChange={set("address")} className={input} />
          </div>
          <p className="text-[11px] text-gray-500">
            Leads with the same website domain, phone number or email as an existing lead are refused as duplicates.
          </p>
          <div className="pt-3 flex items-center justify-end gap-2 border-t border-gray-100">
            <button type="button" onClick={close} className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={loading} className="px-5 py-2 rounded-lg bg-[#101513] text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-60">
              {loading ? <Loader2 size={14} className="animate-spin" /> : "Save lead"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
