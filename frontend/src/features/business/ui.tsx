"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { X, CheckCircle2, AlertCircle } from "lucide-react";

/** Accessible modal: Escape closes, focus moves into the dialog. */
export function Modal({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Callers usually pass an inline onClose; keep the latest in a ref so the effects below
  // run only when the dialog opens, not on every render (which used to steal focus mid-typing).
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  useEffect(() => {
    if (!open) return;
    // First form field, else the first button that is not the close (X) button.
    const root = ref.current;
    const target =
      root?.querySelector<HTMLElement>("input:not([readonly]), select, textarea") ??
      root?.querySelector<HTMLElement>("input, button:not([aria-label='Close'])");
    target?.focus();
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl text-[#101413]">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-bold">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100">
            <X size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export type Notice = { kind: "ok" | "error"; text: string } | null;

/** One toast at a time: successes fade, errors stay until dismissed. */
export function useNotice() {
  const [notice, setNotice] = useState<Notice>(null);
  const flash = useCallback((kind: "ok" | "error", text: string) => {
    setNotice({ kind, text });
    if (kind === "ok") setTimeout(() => setNotice((n) => (n?.text === text ? null : n)), 4000);
  }, []);
  const view = notice ? (
    <div
      role={notice.kind === "error" ? "alert" : "status"}
      className={`fixed bottom-6 right-6 z-[60] p-3 rounded-xl text-xs font-bold shadow-2xl flex items-center gap-2 max-w-sm ${
        notice.kind === "ok" ? "bg-[#101513] text-white" : "bg-red-50 border border-red-200 text-red-800"
      }`}
    >
      {notice.kind === "ok" ? <CheckCircle2 size={16} className="text-[#0da66c]" /> : <AlertCircle size={16} />}
      <span>{notice.text}</span>
      {notice.kind === "error" && (
        <button onClick={() => setNotice(null)} className="ml-2 underline font-semibold">Dismiss</button>
      )}
    </div>
  ) : null;
  return { flash, view };
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body: string; action?: ReactNode }) {
  return (
    <div className="py-14 px-6 text-center flex flex-col items-center">
      <div className="w-11 h-11 rounded-full bg-gray-50 border border-gray-200 flex items-center justify-center text-gray-400 mb-3">{icon}</div>
      <p className="text-sm font-bold text-[#101413]">{title}</p>
      <p className="text-xs text-gray-500 max-w-sm mt-1">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
