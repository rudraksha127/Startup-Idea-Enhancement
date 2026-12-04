"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Mail, Phone, Search } from "lucide-react";
import { apiError, formatDate, type Lead } from "@/features/leads/lead-model";

interface LeadContact {
  contactId: string;
  kind: "email" | "phone";
  value: string;
  display: string;
  whatsapp: boolean;
  roleAddress: boolean;
  source: "business_website" | "openstreetmap";
  sourceUrl: string;
  foundAt: string;
}

interface FindResult {
  added: number;
  skippedOptedOut: number;
  pagesChecked: string[];
  reachable: boolean;
  filled: { email?: string; phone?: string };
}

const SOURCE_LABEL: Record<LeadContact["source"], string> = {
  business_website: "Their website",
  openstreetmap: "OpenStreetMap listing",
};

function SourceLink({ c }: { c: LeadContact }) {
  if (/^https?:\/\//.test(c.sourceUrl)) {
    return (
      <a href={c.sourceUrl} target="_blank" rel="noreferrer noopener" className="underline break-all">
        {c.sourceUrl}
      </a>
    );
  }
  return <span className="break-all">{c.sourceUrl}</span>;
}

/**
 * Contacts the business publishes itself (decision D-contacts): found on its own website or its
 * OpenStreetMap listing, each with the page and date it came from. Opted-out contacts are never stored.
 */
export function ContactsTab({ lead, onChanged }: { lead: Lead; onChanged: () => void }) {
  const path = `/api/leads/${encodeURIComponent(lead.leadId)}/contacts`;
  const [contacts, setContacts] = useState<LeadContact[] | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<FindResult | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) {
      setError(await apiError(res, "Could not load contacts"));
      return;
    }
    const data = await res.json();
    setContacts(data.contacts ?? []);
    setCheckedAt(data.checkedAt ?? null);
    setError(null);
  }, [path]);

  useEffect(() => {
    load();
  }, [load]);

  const find = async () => {
    setRunning(true);
    setResult(null);
    try {
      const res = await fetch(`${path}/find`, { method: "POST" });
      if (!res.ok) {
        setError(await apiError(res, "Could not check the website"));
        return;
      }
      const data = await res.json();
      setContacts(data.contacts ?? []);
      setCheckedAt(data.checkedAt ?? null);
      setResult({ added: data.added, skippedOptedOut: data.skippedOptedOut, pagesChecked: data.pagesChecked ?? [], reachable: data.reachable, filled: data.filled ?? {} });
      setError(null);
      if (data.filled?.email || data.filled?.phone) onChanged();
    } catch {
      setError("Network error: the website was not checked");
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-5 space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="text-sm font-bold text-[#101413]">Contacts</h2>
          <p className="text-gray-500 mt-1">
            Only what the business publishes itself: email and phone links or text on its own website (home page and one contact page),
            or its OpenStreetMap listing. Nothing is guessed, opted-out contacts are never stored, and nobody is contacted.
          </p>
          <p className="text-gray-400 mt-1">{checkedAt ? `Website last checked ${formatDate(checkedAt)}` : "Website not checked yet"}</p>
        </div>
        <button
          type="button"
          onClick={find}
          disabled={running || !lead.website}
          title={lead.website ? undefined : "No website on this lead"}
          className="h-8 px-3.5 rounded-lg bg-[#101513] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {running ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />} Find contacts on their website
        </button>
      </div>

      {!lead.website && <p className="text-gray-500">This lead has no website, so contacts have to be added by hand (edit the lead).</p>}
      {error && <p role="alert" className="p-2 rounded-lg bg-red-50 border border-red-200 text-red-800">{error}</p>}
      {result && (
        <p role="status" className="p-2 rounded-lg bg-gray-50 border border-gray-200 text-gray-700">
          {result.reachable
            ? `Checked ${result.pagesChecked.length} page${result.pagesChecked.length === 1 ? "" : "s"}: ${result.added} new contact${result.added === 1 ? "" : "s"}.`
            : "The website did not respond, so nothing was found."}
          {result.skippedOptedOut > 0 && ` ${result.skippedOptedOut} not stored because they are on your opt-out list.`}
          {result.filled.email && ` Lead email set to ${result.filled.email}.`}
          {result.filled.phone && ` Lead phone set to ${result.filled.phone}.`}
        </p>
      )}

      {contacts === null ? (
        <p className="text-gray-400">Loading…</p>
      ) : contacts.length === 0 ? (
        <p className="text-gray-500">No contacts stored.</p>
      ) : (
        <ul className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
          {contacts.map((c) => (
            <li key={c.contactId} className="px-3 py-2 flex flex-wrap items-start gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#101413] min-w-[14rem]">
                {c.kind === "email" ? <Mail size={12} /> : <Phone size={12} />}
                {c.kind === "email" ? <a href={`mailto:${c.value}`} className="underline">{c.value}</a> : c.display}
              </span>
              <span className="flex gap-1">
                {c.roleAddress && <span className="px-1.5 py-0.5 rounded-full border border-gray-200 text-[10px] text-gray-600">business mailbox</span>}
                {c.whatsapp && <span className="px-1.5 py-0.5 rounded-full border border-emerald-200 text-[10px] text-emerald-800">WhatsApp</span>}
              </span>
              <span className="basis-full text-[11px] text-gray-500">
                {SOURCE_LABEL[c.source]} · <SourceLink c={c} /> · found {formatDate(c.foundAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
