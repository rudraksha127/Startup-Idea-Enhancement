"use client";

import { useState } from "react";
import { X, Loader2 } from "lucide-react";
import { apiError, type Lead } from "../lead-model";

interface ConvertLeadDialogProps {
  lead: Lead;
  isOpen: boolean;
  onClose: () => void;
  onConverted: (result: { clientId: string; projectId?: string; alreadyConverted: boolean }) => void;
}

/**
 * Lead → client. The API does it in one transaction and is idempotent, so a double click or a
 * retry cannot create a second client. No value is assumed: an empty deal value is stored as 0.
 */
export function ConvertLeadDialog({ lead, isOpen, onClose, onConverted }: ConvertLeadDialogProps) {
  const [dealValue, setDealValue] = useState("");
  const [projectTitle, setProjectTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const value = dealValue.trim() === "" ? undefined : Number(dealValue);
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      setError("Deal value must be a positive number");
      setSaving(false);
      return;
    }
    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(lead.id)}/convert`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dealValue: value, projectTitle: projectTitle.trim() || undefined }),
      });
      if (!res.ok) {
        setError(await apiError(res, "Conversion failed"));
        return;
      }
      const data = await res.json();
      onConverted({ clientId: data.client?.clientId, projectId: data.project?.projectId, alreadyConverted: !!data.alreadyConverted });
      onClose();
    } catch {
      setError("Network error: the lead was not converted");
    } finally {
      setSaving(false);
    }
  };

  const input = "w-full px-3 py-1.5 rounded-lg border border-gray-300 focus:outline-none focus:ring-1 focus:ring-[#0d251f]";

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="convert-title" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#161f1b]/15 p-6 shadow-2xl text-[#101413]">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
          <h3 id="convert-title" className="font-serif text-xl font-bold">Convert to client</h3>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded-lg text-gray-400 hover:text-black hover:bg-black/5">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-3 text-xs">
          <p className="text-gray-600">
            Creates a client from <strong>{lead.businessName}</strong> and marks the lead as Won.
          </p>
          <div>
            <label htmlFor="deal-value" className="block font-semibold mb-1">Agreed deal value (₹)</label>
            <input id="deal-value" inputMode="decimal" value={dealValue} onChange={(e) => setDealValue(e.target.value)} placeholder="Leave empty if not agreed yet" className={input} />
          </div>
          <div>
            <label htmlFor="project-title" className="block font-semibold mb-1">First project (optional)</label>
            <input id="project-title" maxLength={200} value={projectTitle} onChange={(e) => setProjectTitle(e.target.value)} placeholder="e.g. Clinic website rebuild" className={input} />
            <p className="text-[11px] text-gray-500 mt-1">A project is created only if you give it a title.</p>
          </div>
          {error && <div role="alert" className="p-2.5 rounded-lg bg-red-50 text-red-700">{error}</div>}
          <div className="pt-3 flex items-center justify-end gap-2 border-t border-gray-100">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 font-semibold">Cancel</button>
            <button type="submit" disabled={saving} className="px-5 py-2 rounded-lg bg-[#0da66c] hover:bg-[#0b8c5b] text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-60">
              {saving ? <Loader2 size={14} className="animate-spin" /> : "Convert"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
