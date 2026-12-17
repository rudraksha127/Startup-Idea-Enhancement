"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Ban,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  Send,
  ShieldOff,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { bodyError, formatDate, inputClass, labelClass, primaryButton, secondaryButton } from "@/features/business/model";
import { downloadCsv } from "@/features/business/csv";
import { EmptyState, Modal, useNotice } from "@/features/business/ui";
import { useCurrentUser } from "@/lib/hooks/use-current-user";

type Status = "Draft" | "Pending_Approval" | "Approved" | "Rejected" | "Sent" | "Replied";
type Channel = "Email" | "WhatsApp";

interface Message {
  id: string;
  leadId: string;
  businessName: string | null;
  channel: Channel;
  recipient: string | null;
  subject: string;
  body: string;
  status: Status;
  approvedAt: string | null;
  rejectedReason: string | null;
  sentAt: string | null;
  createdAt: string;
  updatedAt: string;
  suppressed: boolean;
}

interface Reply {
  id: string;
  messageId: string | null;
  body: string;
  intent: string;
  sentiment: string;
  receivedAt: string;
}

interface Suppression {
  id: string;
  kind: "email" | "phone";
  value: string;
  reason: string;
  source: "manual" | "reply";
  createdAt: string;
}

interface LeadOption {
  leadId: string;
  businessName: string;
  email?: string;
  phone?: string;
  city?: string;
}

const TABS: { status: Status; label: string }[] = [
  { status: "Draft", label: "Drafts" },
  { status: "Pending_Approval", label: "Awaiting approval" },
  { status: "Approved", label: "Ready to send" },
  { status: "Sent", label: "Sent" },
  { status: "Replied", label: "Replied" },
  { status: "Rejected", label: "Rejected" },
];

const STATUS_STYLE: Record<Status, string> = {
  Draft: "bg-gray-50 text-gray-700 border-gray-200",
  Pending_Approval: "bg-amber-50 text-amber-700 border-amber-200",
  Approved: "bg-sky-50 text-sky-700 border-sky-200",
  Rejected: "bg-red-50 text-red-700 border-red-200",
  Sent: "bg-emerald-50 text-emerald-700 border-emerald-200",
  Replied: "bg-violet-50 text-violet-700 border-violet-200",
};

const INTENTS = [
  { value: "POSITIVE_LEAD", label: "Interested" },
  { value: "INFORMATION_REQUEST", label: "Asked a question / for prices" },
  { value: "OBJECTION", label: "Objection" },
  { value: "NOT_INTERESTED", label: "Not interested" },
  { value: "OUT_OF_OFFICE", label: "Auto-reply / away" },
];
const intentLabel = (v: string) => INTENTS.find((i) => i.value === v)?.label ?? v;

/** A starting point the founder edits. Placeholders are filled from the lead when the draft is saved. */
const STARTER = {
  Email: {
    subject: "A quick idea for {{business_name}}'s website",
    body:
      "Hi {{contact_name}},\n\nI came across {{business_name}} in {{city}} and had a look at your website ({{website}}).\n\n[One specific thing you noticed, and what it costs them.]\n\nI build fast, mobile-friendly sites for local businesses. Would a 10-minute call this week be useful?\n\nThanks,\n[Your name]\n\nIf you'd rather not hear from me, just reply \"stop\" and I won't contact you again.",
  },
  WhatsApp: {
    subject: "",
    body:
      "Hi, this is [your name], a web developer. I looked at {{business_name}}'s online presence and noticed [one specific thing]. Could I share a quick suggestion? Reply STOP and I won't message again.",
  },
};

const isAdmin = (role?: string) => ["owner", "founder", "admin"].includes((role ?? "").toLowerCase());

/** Opens the founder's own email app or WhatsApp with the approved text. AgencyOS itself sends nothing. */
function sendLink(m: Message): string | null {
  if (!m.recipient) return null;
  if (m.channel === "Email") {
    return `mailto:${m.recipient}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
  }
  return `https://wa.me/${m.recipient.replace(/\D/g, "")}?text=${encodeURIComponent(m.body)}`;
}

async function post(url: string, body?: unknown, method = "POST") {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(bodyError(data, "Something went wrong"));
  return data;
}

function OutreachWorkspace() {
  const params = useSearchParams();
  const router = useRouter();
  const me = useCurrentUser();
  const admin = isAdmin(me?.role);
  const { flash, view: notice } = useNotice();

  const [tab, setTab] = useState<Status>("Draft");
  const [messages, setMessages] = useState<Message[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [replies, setReplies] = useState<Reply[]>([]);
  const [suppressions, setSuppressions] = useState<Suppression[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [leadQuery, setLeadQuery] = useState("");
  const [leadOptions, setLeadOptions] = useState<LeadOption[]>([]);
  const [lead, setLead] = useState<LeadOption | null>(null);
  const [channel, setChannel] = useState<Channel>("Email");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [composerError, setComposerError] = useState<string | null>(null);

  // detail-panel forms
  const [editing, setEditing] = useState(false);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [replyText, setReplyText] = useState("");
  const [replyIntent, setReplyIntent] = useState("POSITIVE_LEAD");
  const [replyOptOut, setReplyOptOut] = useState(false);

  // opt-out form
  const [optValue, setOptValue] = useState("");
  const [optReason, setOptReason] = useState("");

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [m, r, s] = await Promise.all([
        fetch(`/api/outreach/messages?status=${tab}`, { cache: "no-store" }),
        fetch("/api/outreach/replies", { cache: "no-store" }),
        fetch("/api/outreach/suppressions", { cache: "no-store" }),
      ]);
      const md = await m.json().catch(() => ({}));
      if (!m.ok) throw new Error(bodyError(md, "Could not load messages"));
      setMessages(md.messages ?? []);
      setCounts(md.counts ?? {});
      if (r.ok) setReplies((await r.json()).data ?? []);
      if (s.ok) setSuppressions((await s.json()).data ?? []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load messages");
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    load();
  }, [load]);

  const selected = useMemo(() => messages.find((m) => m.id === selectedId) ?? null, [messages, selectedId]);

  useEffect(() => {
    setEditing(false);
    setRejectReason("");
    setReplyText("");
    setReplyOptOut(false);
  }, [selectedId]);

  // Lead search for the composer.
  useEffect(() => {
    if (!composerOpen) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      const qs = new URLSearchParams({ limit: "20" });
      if (leadQuery.trim()) qs.set("search", leadQuery.trim());
      try {
        const res = await fetch(`/api/leads?${qs}`, { signal: ctrl.signal, cache: "no-store" });
        if (res.ok) setLeadOptions(((await res.json()).leads ?? []) as LeadOption[]);
      } catch {
        /* aborted */
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [leadQuery, composerOpen]);

  const openComposer = useCallback((preset?: LeadOption | null) => {
    setLead(preset ?? null);
    setChannel(preset && !preset.email && preset.phone ? "WhatsApp" : "Email");
    setSubject("");
    setBody("");
    setLeadQuery("");
    setComposerError(null);
    setComposerOpen(true);
  }, []);

  // /outreach?leadId=… (from a lead page) opens the composer for that lead.
  useEffect(() => {
    const leadId = params.get("leadId");
    if (!leadId) return;
    fetch(`/api/leads/${encodeURIComponent(leadId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const l = d?.lead ?? d?.data;
        if (l?.leadId) openComposer(l);
        router.replace("/outreach", { scroll: false });
      })
      .catch(() => undefined);
  }, [params, openComposer, router]);

  const createDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lead) return setComposerError("Choose a lead first.");
    setBusy(true);
    setComposerError(null);
    try {
      const data = await post("/api/outreach/messages", {
        leadId: lead.leadId,
        channel,
        ...(channel === "Email" ? { subject } : {}),
        body,
      });
      setComposerOpen(false);
      setTab("Draft");
      setSelectedId(data.data.id);
      await load();
      flash("ok", "Draft saved");
    } catch (err) {
      setComposerError(err instanceof Error ? err.message : "Could not save the draft");
    } finally {
      setBusy(false);
    }
  };

  /** Runs one workflow step; on success shows the message in its new tab. */
  const act = async (m: Message, action: string, payload: unknown, okText: string, nextTab?: Status) => {
    setBusy(true);
    try {
      const data = await post(`/api/outreach/messages/${encodeURIComponent(m.id)}/${action}`, payload ?? {});
      flash("ok", okText);
      if (nextTab && nextTab !== tab) setTab(nextTab);
      else await load();
      const msg: Message | undefined = data.data?.message ?? data.data;
      if (msg?.id) setSelectedId(msg.id);
      return data;
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not update the message");
      await load();
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (m: Message) => {
    setBusy(true);
    try {
      await post(`/api/outreach/messages/${encodeURIComponent(m.id)}`, { ...(m.channel === "Email" ? { subject: editSubject } : {}), body: editBody }, "PATCH");
      setEditing(false);
      if (tab !== "Draft") setTab("Draft");
      else await load();
      flash("ok", "Draft updated");
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not save");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (m: Message) => {
    if (!window.confirm("Delete this message? This cannot be undone.")) return;
    try {
      await post(`/api/outreach/messages/${encodeURIComponent(m.id)}`, undefined, "DELETE");
      setSelectedId(null);
      await load();
      flash("ok", "Message deleted");
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not delete");
    }
  };

  const copyText = async (m: Message) => {
    try {
      await navigator.clipboard.writeText(m.channel === "Email" ? `${m.subject}\n\n${m.body}` : m.body);
      flash("ok", "Message copied");
    } catch {
      flash("error", "Copy failed. Select the text and copy it manually.");
    }
  };

  const bulkApprovePending = async () => {
    setBusy(true);
    try {
      const res = await post("/api/outreach/bulk-approve", { limit: 100 });
      const d = res.data ?? {};
      flash("ok", `Approved ${d.approved ?? 0} messages (${d.skippedSuppressed ?? 0} opt-out skipped)`);
      setTab("Approved");
      await load();
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Bulk approve failed");
    } finally {
      setBusy(false);
    }
  };

  const exportApprovedBatch = () => {
    const eligible = messages.filter((m) => !m.suppressed);
    if (eligible.length === 0) return;
    downloadCsv(
      "agencyos-approved-cold-outreach.csv",
      ["Business", "Channel", "Recipient", "Subject", "Body", "Send Link"],
      eligible.map((m) => [m.businessName ?? "", m.channel, m.recipient ?? "", m.subject, m.body, sendLink(m) ?? ""])
    );
    flash("ok", `Exported ${eligible.length} approved outreach messages`);
  };

  const addOptOut = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const data = await post("/api/outreach/suppressions", { value: optValue, reason: optReason });
      flash("ok", data.data.added ? `${data.data.entry.value} will not be contacted` : "Already on the list");
      setOptValue("");
      setOptReason("");
      await load();
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not add");
    }
  };

  const removeOptOut = async (s: Suppression) => {
    if (!window.confirm(`Allow contacting ${s.value} again? Only do this if they asked to hear from you.`)) return;
    try {
      await post(`/api/outreach/suppressions/${encodeURIComponent(s.id)}`, undefined, "DELETE");
      await load();
      flash("ok", "Removed from the opt-out list");
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not remove");
    }
  };

  const messageReplies = selected ? replies.filter((r) => r.messageId === selected.id) : [];

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#101413]">Outreach</h1>
          <p className="text-xs text-gray-500 mt-1 max-w-2xl">
            Draft a message to a lead, get it approved, then send it yourself from your own email or WhatsApp and mark it sent.
            AgencyOS never sends anything on its own.
          </p>
        </div>
        <button className={primaryButton} onClick={() => openComposer()}>
          <Plus size={14} /> New message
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

      <nav aria-label="Message status" className="flex flex-wrap items-center gap-1.5">
        {TABS.map((t) => (
          <button
            key={t.status}
            onClick={() => {
              setTab(t.status);
              setSelectedId(null);
            }}
            aria-current={tab === t.status ? "page" : undefined}
            className={`h-8 px-3 rounded-lg text-xs font-semibold border ${
              tab === t.status ? "bg-[#101513] text-white border-[#101513]" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
            }`}
          >
            {t.label} ({counts[t.status] ?? 0})
          </button>
        ))}
        {tab === "Pending_Approval" && admin && messages.length > 0 && (
          <button type="button" onClick={bulkApprovePending} disabled={busy} className={`${primaryButton} ml-auto h-8`}>
            <Check size={13} /> Sign off all eligible
          </button>
        )}
        {tab === "Approved" && messages.length > 0 && (
          <button type="button" onClick={exportApprovedBatch} className={`${secondaryButton} ml-auto h-8`}>
            <Download size={13} /> Export approved CSV
          </button>
        )}
      </nav>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section aria-label="Messages" className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
          {loading ? (
            <p className="p-6 flex items-center gap-2 text-sm text-gray-500">
              <Loader2 size={16} className="animate-spin" /> Loading…
            </p>
          ) : messages.length === 0 ? (
            <EmptyState
              icon={<Send size={18} />}
              title={`No ${TABS.find((t) => t.status === tab)?.label.toLowerCase()}`}
              body={tab === "Draft" ? "Start with a lead that has an email address or phone number." : "Messages appear here as they move through approval."}
              action={
                tab === "Draft" ? (
                  <button className={primaryButton} onClick={() => openComposer()}>
                    <Plus size={14} /> New message
                  </button>
                ) : undefined
              }
            />
          ) : (
            <ul className="divide-y divide-gray-100">
              {messages.map((m) => (
                <li key={m.id}>
                  <button
                    onClick={() => setSelectedId(m.id)}
                    className={`w-full text-left p-4 hover:bg-gray-50 ${selectedId === m.id ? "bg-emerald-50/60 dark:bg-emerald-900/25" : ""}`}
                  >
                    <div className="flex items-center gap-2">
                      {m.channel === "Email" ? <Mail size={14} className="text-gray-400" /> : <MessageCircle size={14} className="text-gray-400" />}
                      <span className="text-xs font-bold text-[#101413] truncate">{m.businessName ?? "Deleted lead"}</span>
                      {m.suppressed && <span className="text-[10px] font-bold text-red-700">OPTED OUT</span>}
                      <span className="ml-auto text-[11px] text-gray-400 shrink-0">{formatDate(m.updatedAt)}</span>
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1 truncate">{m.channel === "Email" && m.subject ? m.subject : m.body}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Message" className="bg-white rounded-2xl border border-gray-200 p-5 min-h-[240px]">
          {!selected ? (
            <p className="text-xs text-gray-500">Select a message to see it and move it forward.</p>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-[#101413]">
                    <Link href={`/leads/${selected.leadId}`} className="hover:underline">
                      {selected.businessName ?? "Lead"}
                    </Link>
                  </h2>
                  <p className="text-[11px] text-gray-500 break-all">
                    {selected.channel} to {selected.recipient ?? "—"}
                  </p>
                </div>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${STATUS_STYLE[selected.status]}`}>
                  {TABS.find((t) => t.status === selected.status)?.label}
                </span>
              </div>

              {selected.suppressed && selected.status !== "Sent" && selected.status !== "Replied" && (
                <p role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs flex gap-2">
                  <Ban size={15} className="shrink-0" /> This contact is on your opt-out list. The message cannot be approved or sent.
                </p>
              )}
              {selected.status === "Rejected" && selected.rejectedReason && (
                <p className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">Rejected: {selected.rejectedReason}</p>
              )}

              {editing ? (
                <div className="space-y-2">
                  {selected.channel === "Email" && (
                    <input aria-label="Subject" className={inputClass} value={editSubject} onChange={(e) => setEditSubject(e.target.value)} />
                  )}
                  <textarea aria-label="Message" rows={10} className={`${inputClass} h-auto py-2`} value={editBody} onChange={(e) => setEditBody(e.target.value)} />
                  <div className="flex gap-2">
                    <button className={primaryButton} disabled={busy || !editBody.trim()} onClick={() => saveEdit(selected)}>
                      Save
                    </button>
                    <button className={secondaryButton} onClick={() => setEditing(false)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-gray-200 bg-gray-50/60 dark:bg-[#111715] dark:border-[#2b3833] dark:text-gray-100 p-4 text-xs text-[#101413]">
                  {selected.channel === "Email" && <p className="font-bold mb-2">{selected.subject || "(no subject)"}</p>}
                  <p className="whitespace-pre-wrap">{selected.body}</p>
                </div>
              )}

              {!editing && (
                <div className="flex flex-wrap gap-2">
                  {(selected.status === "Draft" || selected.status === "Rejected") && (
                    <button
                      className={secondaryButton}
                      onClick={() => {
                        setEditSubject(selected.subject);
                        setEditBody(selected.body);
                        setEditing(true);
                      }}
                    >
                      <Pencil size={13} /> Edit
                    </button>
                  )}
                  {selected.status === "Draft" && (
                    <button className={primaryButton} disabled={busy || selected.suppressed} onClick={() => act(selected, "submit", {}, "Sent for approval", "Pending_Approval")}>
                      <Send size={13} /> Submit for approval
                    </button>
                  )}
                  {selected.status === "Pending_Approval" && admin && (
                    <button className={primaryButton} disabled={busy || selected.suppressed} onClick={() => act(selected, "approve", {}, "Approved: ready to send", "Approved")}>
                      <Check size={13} /> Approve
                    </button>
                  )}
                  {selected.status === "Approved" && (
                    <>
                      {sendLink(selected) && !selected.suppressed && (
                        <a className={primaryButton} href={sendLink(selected)!} target="_blank" rel="noopener noreferrer">
                          <ExternalLink size={13} /> {selected.channel === "Email" ? "Open in my email app" : "Open in WhatsApp"}
                        </a>
                      )}
                      <button className={secondaryButton} onClick={() => copyText(selected)}>
                        <Copy size={13} /> Copy text
                      </button>
                      <button
                        className={secondaryButton}
                        disabled={busy || selected.suppressed}
                        onClick={() => window.confirm("Did you send this message yourself? It will be recorded as sent now.") && act(selected, "mark-sent", {}, "Recorded as sent", "Sent")}
                      >
                        <Check size={13} /> I sent it
                      </button>
                    </>
                  )}
                  {(selected.status === "Pending_Approval" || selected.status === "Approved") && (
                    <button className={secondaryButton} disabled={busy} onClick={() => act(selected, "draft", {}, "Moved back to drafts", "Draft")}>
                      <Undo2 size={13} /> Back to draft
                    </button>
                  )}
                  {selected.status !== "Sent" && selected.status !== "Replied" && (
                    <button className={secondaryButton} onClick={() => remove(selected)} aria-label="Delete message">
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              )}

              {selected.status === "Pending_Approval" && !admin && (
                <p className="text-[11px] text-gray-500">An owner or admin needs to approve this message.</p>
              )}

              {selected.status === "Pending_Approval" && admin && (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    act(selected, "reject", { reason: rejectReason }, "Rejected", "Rejected");
                  }}
                >
                  <input aria-label="Reason for rejecting" placeholder="Reason, if rejecting" className={inputClass} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
                  <button className={secondaryButton} disabled={busy || !rejectReason.trim()}>
                    <X size={13} /> Reject
                  </button>
                </form>
              )}

              {selected.status === "Sent" && (
                <form
                  className="space-y-2 border-t border-gray-100 pt-4"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const data = await act(selected, "reply", { body: replyText, intent: replyIntent, optOut: replyOptOut }, "Reply recorded", "Replied");
                    if (data?.data?.suppressed) flash("ok", "Reply recorded. The sender asked to stop and is now on your opt-out list.");
                  }}
                >
                  <p className="text-xs font-bold text-[#101413]">Did they reply? Paste it here.</p>
                  <textarea aria-label="Their reply" rows={4} className={`${inputClass} h-auto py-2`} value={replyText} onChange={(e) => setReplyText(e.target.value)} />
                  <div className="flex flex-wrap items-center gap-3">
                    <select aria-label="What they said" className={`${inputClass} w-auto`} value={replyIntent} onChange={(e) => setReplyIntent(e.target.value)}>
                      {INTENTS.map((i) => (
                        <option key={i.value} value={i.value}>
                          {i.label}
                        </option>
                      ))}
                    </select>
                    <label className="text-xs text-gray-700 flex items-center gap-1.5">
                      <input type="checkbox" checked={replyOptOut} onChange={(e) => setReplyOptOut(e.target.checked)} /> They asked not to be contacted
                    </label>
                    <button className={primaryButton} disabled={busy || !replyText.trim()}>
                      Save reply
                    </button>
                  </div>
                  <p className="text-[11px] text-gray-500">Words like “stop” or “unsubscribe” add them to the opt-out list automatically.</p>
                </form>
              )}

              {messageReplies.length > 0 && (
                <div className="space-y-2 border-t border-gray-100 pt-4">
                  {messageReplies.map((r) => (
                    <div key={r.id} className="rounded-xl border border-violet-200 bg-violet-50/50 dark:bg-violet-950/30 dark:border-violet-900 p-3 text-xs">
                      <p className="font-bold text-[#101413] dark:text-gray-100">
                        Reply · {intentLabel(r.intent)} <span className="font-normal text-gray-500">· {formatDate(r.receivedAt)}</span>
                      </p>
                      <p className="whitespace-pre-wrap mt-1 text-gray-700 dark:text-gray-300">{r.body}</p>
                    </div>
                  ))}
                  {selected.suppressed ? (
                    <p className="text-[11px] text-gray-500">They asked not to be contacted and are on your opt-out list.</p>
                  ) : (
                    <Link href={`/leads/${selected.leadId}`} className="text-xs font-semibold underline">
                      Move the lead forward in the pipeline
                    </Link>
                  )}
                </div>
              )}

              <p className="text-[11px] text-gray-400">
                Created {formatDate(selected.createdAt)}
                {selected.approvedAt && ` · approved ${formatDate(selected.approvedAt)}`}
                {selected.sentAt && ` · sent ${formatDate(selected.sentAt)}`}
              </p>
            </div>
          )}
        </section>
      </div>

      <section aria-label="Opt-out list" className="bg-white rounded-2xl border border-gray-200 p-5">
        <h2 className="text-sm font-bold text-[#101413] flex items-center gap-2">
          <ShieldOff size={16} /> Opt-out list ({suppressions.length})
        </h2>
        <p className="text-xs text-gray-500 mt-1 mb-3">
          People who asked not to be contacted. Nothing can be drafted, approved or marked sent to them (DPDP Act, TRAI rules).
        </p>
        <form onSubmit={addOptOut} className="flex flex-wrap gap-2 mb-3">
          <input aria-label="Email or phone" placeholder="Email or phone number" className={`${inputClass} max-w-xs`} value={optValue} onChange={(e) => setOptValue(e.target.value)} />
          <input aria-label="Reason" placeholder="Reason (optional)" className={`${inputClass} max-w-xs`} value={optReason} onChange={(e) => setOptReason(e.target.value)} />
          <button className={primaryButton} disabled={!optValue.trim()}>
            <Plus size={13} /> Add
          </button>
        </form>
        {suppressions.length === 0 ? (
          <p className="text-xs text-gray-500">Nobody yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {suppressions.map((s) => (
              <li key={s.id} className="py-2 flex flex-wrap items-center gap-3 text-xs">
                <span className="font-mono text-[#101413] break-all">{s.value}</span>
                <span className="text-gray-500">{s.reason || (s.source === "reply" ? "From a reply" : "")}</span>
                <span className="ml-auto text-gray-400">{formatDate(s.createdAt)}</span>
                {admin && (
                  <button className={secondaryButton} onClick={() => removeOptOut(s)} aria-label={`Remove ${s.value} from the opt-out list`}>
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal title="New message" open={composerOpen} onClose={() => setComposerOpen(false)}>
        <form onSubmit={createDraft} className="space-y-3">
          {lead ? (
            <div className="flex items-center gap-2 p-2.5 rounded-lg border border-gray-200 text-xs">
              <div className="min-w-0 flex-1">
                <p className="font-bold">{lead.businessName}</p>
                <p className="text-gray-500 truncate">{[lead.email, lead.phone, lead.city].filter(Boolean).join(" · ") || "No email or phone on this lead"}</p>
              </div>
              <button type="button" className={secondaryButton} onClick={() => setLead(null)}>
                Change
              </button>
            </div>
          ) : (
            <div>
              <label htmlFor="lead-search" className={labelClass}>
                Lead
              </label>
              <input id="lead-search" placeholder="Search your leads" className={inputClass} value={leadQuery} onChange={(e) => setLeadQuery(e.target.value)} />
              <ul className="mt-1 max-h-48 overflow-y-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
                {leadOptions.length === 0 ? (
                  <li className="p-2.5 text-xs text-gray-500">
                    No leads found. <Link href="/leads" className="underline font-semibold">Add a lead</Link> first.
                  </li>
                ) : (
                  leadOptions.map((l) => (
                    <li key={l.leadId}>
                      <button
                        type="button"
                        className="w-full text-left p-2.5 text-xs hover:bg-gray-50"
                        onClick={() => {
                          setLead(l);
                          if (!l.email && l.phone) setChannel("WhatsApp");
                        }}
                      >
                        <span className="font-semibold">{l.businessName}</span>
                        <span className="text-gray-500"> · {[l.email, l.phone].filter(Boolean).join(" · ") || "no contact details"}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>
          )}

          <fieldset>
            <legend className={labelClass}>Channel</legend>
            <div className="flex gap-2">
              {(["Email", "WhatsApp"] as Channel[]).map((c) => (
                <label key={c} className={`flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${channel === c ? "border-[#101513] bg-gray-50" : "border-gray-300"}`}>
                  <input type="radio" name="channel" value={c} checked={channel === c} onChange={() => setChannel(c)} /> {c}
                </label>
              ))}
            </div>
          </fieldset>

          {channel === "Email" && (
            <div>
              <label htmlFor="msg-subject" className={labelClass}>
                Subject
              </label>
              <input id="msg-subject" maxLength={200} className={inputClass} value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
          )}
          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="msg-body" className={labelClass}>
                Message
              </label>
              <button
                type="button"
                className="text-[11px] font-semibold underline text-gray-600"
                onClick={() => {
                  setSubject(STARTER[channel].subject);
                  setBody(STARTER[channel].body);
                }}
              >
                Use a starting template
              </button>
            </div>
            <textarea id="msg-body" required rows={9} maxLength={5000} className={`${inputClass} h-auto py-2`} value={body} onChange={(e) => setBody(e.target.value)} />
            <p className="text-[11px] text-gray-500 mt-1">
              Filled in from the lead when you save: {"{{business_name}}"}, {"{{contact_name}}"}, {"{{city}}"}, {"{{website}}"}, {"{{category}}"}. Replace anything in [brackets] yourself.
            </p>
          </div>
          {composerError && (
            <p role="alert" className="text-xs text-red-700 flex items-center gap-1.5">
              <AlertCircle size={13} /> {composerError}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={secondaryButton} onClick={() => setComposerOpen(false)}>
              Cancel
            </button>
            <button type="submit" className={primaryButton} disabled={busy || !lead || !body.trim()}>
              {busy && <Loader2 size={13} className="animate-spin" />} Save draft
            </button>
          </div>
        </form>
      </Modal>

      {notice}
    </div>
  );
}

export default function OutreachPage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-gray-500">Loading…</div>}>
      <OutreachWorkspace />
    </Suspense>
  );
}
