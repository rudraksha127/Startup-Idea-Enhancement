"use client";

import { useState } from "react";
import { Send, Loader2 } from "lucide-react";
import { apiError, formatDate, type Lead, type LeadNote } from "@/features/leads/lead-model";

interface NotesTabProps {
  lead: Lead;
  notes: LeadNote[];
  onNoteAdded: () => void;
}

export function NotesTab({ lead, notes, onNoteAdded }: NotesTabProps) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/leads/${encodeURIComponent(lead.id)}/notes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) {
        setError(await apiError(res, "The note was not saved"));
        return;
      }
      setText("");
      onNoteAdded();
    } catch {
      setError("Network error: the note was not saved");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleAddNote} className="p-4 bg-white rounded-xl border border-gray-200 space-y-2 text-xs">
        <label htmlFor="note-text" className="block text-sm font-bold">Add a note</label>
        <textarea
          id="note-text"
          rows={3}
          maxLength={5000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Call summary, objections, requirements, next step…"
          className="w-full p-3 rounded-lg border border-gray-300 bg-[#faf9f6] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#0d251f]"
        />
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex justify-end">
          <button type="submit" disabled={saving || !text.trim()} className="px-4 py-2 rounded-lg bg-[#101513] hover:bg-[#1a2c27] text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50">
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />} Save note
          </button>
        </div>
      </form>

      <div className="p-4 bg-white rounded-xl border border-gray-200 text-xs">
        <h4 className="font-bold mb-2">Notes ({notes.length})</h4>
        {notes.length === 0 ? (
          <p className="text-gray-400 py-4 text-center">No notes yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {notes.map((note) => (
              <li key={note.noteId} className="py-3">
                <div className="flex items-center gap-2 mb-1 text-[11px]">
                  <span className="font-bold text-[#101413]">{note.author}</span>
                  <span className="text-gray-400">{formatDate(note.createdAt, true)}</span>
                </div>
                <p className="text-[#353b38] leading-relaxed whitespace-pre-wrap">{note.text}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
