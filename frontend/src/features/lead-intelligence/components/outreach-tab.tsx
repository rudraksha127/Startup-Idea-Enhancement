"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2, Send } from "lucide-react";
import { apiError, formatDate, type Lead } from "@/features/leads/lead-model";

interface LeadMessage {
  id: string;
  channel: string;
  recipient: string;
  subject: string | null;
  body: string;
  status: string;
  rejectedReason: string | null;
  sentAt: string | null;
  createdAt: string;
  suppressed: boolean;
}

const STATUS_LABEL: Record<string, string> = {
  Draft: "Draft",
  Pending_Approval: "Waiting for approval",
  Approved: "Approved, not sent",
  Rejected: "Rejected",
  Sent: "Sent",
  Replied: "Replied",
};

/** This lead's outreach messages (the same records as the Outreach page, filtered to the lead). */
export function OutreachTab({ lead }: { lead: Lead }) {
  const [messages, setMessages] = useState<LeadMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch(`/api/outreach/messages?leadId=${encodeURIComponent(lead.leadId)}`, { cache: "no-store" });
      if (cancelled) return;
      if (!res.ok) {
        setError(await apiError(res, "Could not load messages"));
        return;
      }
      const data = await res.json();
      if (!cancelled) setMessages(Array.isArray(data?.messages) ? data.messages : []);
    })().catch(() => !cancelled && setError("Could not load messages"));
    return () => {
      cancelled = true;
    };
  }, [lead.leadId]);

  const draftLink = (
    <Link
      href={`/outreach?leadId=${encodeURIComponent(lead.leadId)}`}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#101413] text-white rounded-lg text-xs font-semibold"
    >
      <Send size={12} /> Draft message
    </Link>
  );

  if (error) return <div className="p-6 bg-white rounded-xl border border-red-200 text-xs text-red-700">{error}</div>;
  if (!messages) {
    return (
      <div className="p-6 bg-white rounded-xl border border-gray-200 text-xs text-gray-500 flex items-center gap-2">
        <Loader2 size={14} className="animate-spin" /> Loading messages…
      </div>
    );
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200">
      <div className="p-4 flex items-center justify-between border-b border-gray-100">
        <p className="text-xs text-gray-500">
          Messages are sent only after approval; opted-out contacts are blocked.
        </p>
        {draftLink}
      </div>
      {messages.length === 0 ? (
        <p className="p-8 text-center text-xs text-gray-500">No messages for this lead yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {messages.map((m) => (
            <li key={m.id} className="p-4 text-xs space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{m.channel}</span>
                <span className="text-gray-500 break-all">to {m.recipient}</span>
                <span className="px-2 py-0.5 rounded-full bg-gray-100 font-medium">{STATUS_LABEL[m.status] ?? m.status}</span>
                {m.suppressed && <span className="px-2 py-0.5 rounded-full bg-red-50 text-red-700 font-medium">Opted out</span>}
                <span className="ml-auto text-gray-400">
                  {m.sentAt ? `Sent ${formatDate(m.sentAt)}` : `Created ${formatDate(m.createdAt)}`}
                </span>
              </div>
              {m.subject && <p className="font-semibold">{m.subject}</p>}
              <p className="text-gray-600 whitespace-pre-wrap line-clamp-3">{m.body}</p>
              {m.status === "Rejected" && m.rejectedReason && <p className="text-red-700">Rejected: {m.rejectedReason}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
