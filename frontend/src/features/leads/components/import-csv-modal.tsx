"use client";

import { useState } from "react";
import { X, UploadCloud, CheckCircle2, AlertCircle, Loader2 } from "lucide-react";

interface ImportCSVModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImportComplete: () => void;
}

interface ImportResult {
  created: number;
  duplicates: Array<{ row: number; businessName: string; reason?: string }>;
  invalid: Array<{ row: number; error: string }>;
  truncated: boolean;
  unmappedHeaders: string[];
}

const REASON: Record<string, string> = {
  googlePlaceId: "same Google place",
  domain: "same website domain",
  phone: "same phone",
  email: "same email",
};

export function ImportCSVModal({ isOpen, onClose, onImportComplete }: ImportCSVModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const close = () => {
    setFile(null);
    setResult(null);
    setError(null);
    onClose();
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setLoading(true);
    setResult(null);
    setError(null);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("source", `CSV: ${file.name}`.slice(0, 100));
    try {
      const res = await fetch("/api/leads/import", { method: "POST", body: formData });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Import failed");
        return;
      }
      setResult(data as ImportResult);
      if (data.created > 0) onImportComplete();
    } catch {
      setError("Network error: nothing was imported");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="import-title" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="relative w-full max-w-lg rounded-2xl bg-white border border-[#161f1b]/15 p-6 shadow-2xl text-[#101413] max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
          <h3 id="import-title" className="font-serif text-xl font-bold">Import leads from CSV</h3>
          <button onClick={close} aria-label="Close" className="p-1 rounded-lg text-gray-400 hover:text-black hover:bg-black/5">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleUpload} className="space-y-4 text-xs">
          <label className="block border-2 border-dashed border-gray-300 rounded-xl p-6 text-center hover:border-[#0da66c] transition-colors cursor-pointer relative bg-[#faf9f6]">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setResult(null);
                setError(null);
              }}
              className="sr-only"
            />
            <UploadCloud size={32} className="mx-auto text-gray-400 mb-2" />
            <div className="font-semibold text-gray-700">{file ? file.name : "Choose a CSV file"}</div>
            <p className="text-[11px] text-gray-500 mt-1">
              Needs a header row with a Company (or Name) column. Also read: Email, Phone, Website, City, Address,
              Category, Contact name. Up to 2,000 rows, 2 MB.
            </p>
          </label>

          {error && (
            <div role="alert" className="p-2.5 rounded-lg bg-red-50 text-red-700 flex items-start gap-1.5">
              <AlertCircle size={14} className="shrink-0 mt-0.5" /> {error}
            </div>
          )}

          {result && (
            <div className="p-3 rounded-lg bg-gray-50 border border-gray-200 space-y-2" aria-live="polite">
              <div className="flex items-center gap-1.5 font-bold text-green-700">
                <CheckCircle2 size={14} /> {result.created} lead{result.created === 1 ? "" : "s"} imported
              </div>
              {result.duplicates.length > 0 && (
                <details>
                  <summary className="cursor-pointer font-semibold text-amber-800">
                    {result.duplicates.length} skipped as duplicates
                  </summary>
                  <ul className="list-disc pl-5 mt-1 max-h-28 overflow-y-auto text-[11px] text-gray-700">
                    {result.duplicates.map((d) => (
                      <li key={d.row}>
                        Row {d.row}: {d.businessName} ({REASON[d.reason ?? ""] ?? "already exists"})
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {result.invalid.length > 0 && (
                <details>
                  <summary className="cursor-pointer font-semibold text-red-700">{result.invalid.length} rows not imported</summary>
                  <ul className="list-disc pl-5 mt-1 max-h-28 overflow-y-auto text-[11px] text-gray-700">
                    {result.invalid.map((r) => (
                      <li key={r.row}>Row {r.row}: {r.error}</li>
                    ))}
                  </ul>
                </details>
              )}
              {result.truncated && <p className="text-amber-800">Only the first 2,000 rows were read.</p>}
              {result.unmappedHeaders.length > 0 && (
                <p className="text-gray-500">Ignored columns: {result.unmappedHeaders.join(", ")}</p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <button type="button" onClick={close} className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 font-semibold">
              Close
            </button>
            <button type="submit" disabled={!file || loading} className="px-5 py-2 rounded-lg bg-[#101513] text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50">
              {loading ? <Loader2 size={14} className="animate-spin" /> : "Import"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
