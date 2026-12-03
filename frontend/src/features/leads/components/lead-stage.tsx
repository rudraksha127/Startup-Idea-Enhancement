"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { STAGE_STYLE, type LeadStage } from "../lead-model";

export function LeadStageBadge({ stage }: { stage: LeadStage }) {
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${STAGE_STYLE[stage]}`}
    >
      {stage}
    </span>
  );
}

interface LeadStageSelectProps {
  stage: LeadStage;
  allowed: LeadStage[];
  /** Resolves when the move is saved; rejects (with a message) when the API refuses it. */
  onMove: (stage: LeadStage, lostReason?: string) => Promise<void>;
  size?: "sm" | "md";
}

/**
 * Offers only the moves the API allows (the transition table lives in Express). Won is not
 * offered here: a lead becomes Won by converting it to a client. Lost asks for a reason.
 */
export function LeadStageSelect({ stage, allowed, onMove, size = "sm" }: LeadStageSelectProps) {
  const [pendingLost, setPendingLost] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const options = allowed.filter((s) => s !== "Won");

  const move = async (next: LeadStage, lostReason?: string) => {
    setSaving(true);
    try {
      await onMove(next, lostReason);
      setPendingLost(false);
      setReason("");
    } finally {
      setSaving(false);
    }
  };

  const cls =
    size === "sm"
      ? "text-[11px] px-2 py-0.5 rounded-md"
      : "text-xs px-2.5 py-1 rounded-lg";

  if (options.length === 0) return <LeadStageBadge stage={stage} />;

  if (pendingLost) {
    return (
      <form
        className="flex items-center gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void move("Lost", reason.trim() || undefined);
        }}
      >
        <input
          autoFocus
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={500}
          placeholder="Why was it lost? (optional)"
          aria-label="Reason the lead was lost"
          className={`${cls} border border-gray-300 bg-white w-44 focus:outline-none focus:ring-1 focus:ring-[#171918]`}
        />
        <button type="submit" disabled={saving} className={`${cls} font-bold bg-[#171918] text-white disabled:opacity-50`}>
          {saving ? <Loader2 size={11} className="animate-spin" /> : "Mark lost"}
        </button>
        <button type="button" onClick={() => setPendingLost(false)} className={`${cls} text-gray-500 hover:text-black`}>
          Cancel
        </button>
      </form>
    );
  }

  return (
    <span className="inline-flex items-center gap-1">
      <select
        value={stage}
        disabled={saving}
        aria-label="Pipeline stage"
        onChange={(e) => {
          const next = e.target.value as LeadStage;
          if (next === stage) return;
          if (next === "Lost") setPendingLost(true);
          else void move(next);
        }}
        className={`${cls} font-bold border border-gray-200 bg-white text-gray-800 focus:outline-none disabled:opacity-60`}
      >
        <option value={stage}>{stage}</option>
        {options.map((s) => (
          <option key={s} value={s}>
            {s === "Lost" ? "Lost…" : `→ ${s}`}
          </option>
        ))}
      </select>
      {saving && <Loader2 size={12} className="animate-spin text-gray-400" />}
    </span>
  );
}
