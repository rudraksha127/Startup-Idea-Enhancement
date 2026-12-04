"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Copy, Link2, Loader2, Plus, Trash2, Users } from "lucide-react";
import { bodyError, formatDate, inputClass, labelClass, primaryButton, secondaryButton } from "@/features/business/model";
import { EmptyState, Modal, useNotice } from "@/features/business/ui";
import { initials, useCurrentUser } from "@/lib/hooks/use-current-user";

interface Member {
  id: string;
  name: string;
  email: string;
  role: string;
  status: "Active" | "Invited";
  inviteExpiresAt: string | null;
  createdAt?: string;
}

const ROLES = ["Founder", "Admin", "Operator", "Developer"] as const;
const ROLE_HELP: Record<string, string> = {
  Founder: "Owner: everything, including other owners",
  Admin: "Manages the team, settings and approvals",
  Operator: "Works leads, clients, projects and billing",
  Developer: "Same access as Operator",
};

const isAdmin = (role?: string) => ["owner", "founder", "admin"].includes((role ?? "").toLowerCase());
const inviteUrl = (token: string) => `${window.location.origin}/invite/${token}`;

function InviteLink({ link, onCopy }: { link: string; onCopy: () => void }) {
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-600">
        AgencyOS does not send email. Send this link to the person yourself. It works once and expires in 7 days.
      </p>
      <div className="flex gap-2">
        <input readOnly value={link} className={`${inputClass} font-mono`} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
        <button type="button" onClick={onCopy} className={primaryButton}>
          <Copy size={13} /> Copy
        </button>
      </div>
    </div>
  );
}

export default function TeamPage() {
  const me = useCurrentUser();
  const admin = isAdmin(me?.role);
  const { flash, view: notice } = useNotice();

  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", role: "Operator" });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/teams/members", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not load the team"));
      setMembers(data.data ?? []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load the team");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      flash("ok", "Invite link copied");
    } catch {
      flash("error", "Copy failed. Select the link and copy it manually.");
    }
  };

  const invite = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      const res = await fetch("/api/teams/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not invite"));
      const { inviteToken, ...member } = data.data;
      setMembers((list) => [...list, member]);
      setLink({ name: member.name, url: inviteUrl(inviteToken) });
      setInviteOpen(false);
      setForm({ name: "", email: "", role: "Operator" });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not invite");
    } finally {
      setBusy(false);
    }
  };

  const renew = async (m: Member) => {
    try {
      const res = await fetch(`/api/teams/members/${encodeURIComponent(m.id)}/invite-link`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not create a new link"));
      const { inviteToken, ...member } = data.data;
      setMembers((list) => list.map((x) => (x.id === m.id ? member : x)));
      setLink({ name: m.name, url: inviteUrl(inviteToken) });
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not create a new link");
    }
  };

  const changeRole = async (m: Member, role: string) => {
    try {
      const res = await fetch(`/api/teams/members/${encodeURIComponent(m.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not change the role"));
      setMembers((list) => list.map((x) => (x.id === m.id ? { ...x, ...data.data } : x)));
      flash("ok", `${m.name} is now ${role}`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not change the role");
    }
  };

  const remove = async (m: Member) => {
    const what = m.status === "Invited" ? `Cancel the invitation for ${m.name}?` : `Remove ${m.name} from the workspace? They will no longer be able to sign in.`;
    if (!window.confirm(what)) return;
    try {
      const res = await fetch(`/api/teams/members/${encodeURIComponent(m.id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not remove"));
      setMembers((list) => list.filter((x) => x.id !== m.id));
      flash("ok", m.status === "Invited" ? "Invitation cancelled" : `${m.name} removed`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not remove");
    }
  };

  const self = (m: Member) => me?.email?.toLowerCase() === m.email.toLowerCase();

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#101413]">Team</h1>
          <p className="text-xs text-gray-500 mt-1">People who can sign in to this workspace.</p>
        </div>
        {admin && (
          <button className={primaryButton} onClick={() => setInviteOpen(true)}>
            <Plus size={14} /> Invite member
          </button>
        )}
      </header>

      {loadError && (
        <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle size={15} /> {loadError}
          <button onClick={load} className="ml-auto underline font-semibold">
            Retry
          </button>
        </p>
      )}

      <section aria-label="Members" className="bg-white rounded-2xl border border-gray-200">
        {loading ? (
          <p className="p-6 flex items-center gap-2 text-sm text-gray-500">
            <Loader2 size={16} className="animate-spin" /> Loading…
          </p>
        ) : members.length === 0 ? (
          <EmptyState icon={<Users size={18} />} title="No members" body="Nobody is listed for this workspace." />
        ) : (
          <ul className="divide-y divide-gray-100">
            {members.map((m) => (
              <li key={m.id} className="p-4 flex flex-wrap items-center gap-3">
                <span className="w-9 h-9 rounded-full bg-[#101513] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {initials(m.name)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#101413]">
                    {m.name} {self(m) && <span className="font-normal text-gray-500">(you)</span>}
                  </p>
                  <p className="text-[11px] text-gray-500 break-all">{m.email}</p>
                  <p className="text-[11px] text-gray-400">
                    {m.status === "Invited"
                      ? m.inviteExpiresAt && new Date(m.inviteExpiresAt) < new Date()
                        ? "Invite link expired"
                        : `Invited · link expires ${m.inviteExpiresAt ? formatDate(m.inviteExpiresAt) : "—"}`
                      : m.createdAt
                        ? `Joined ${formatDate(m.createdAt)}`
                        : "Active"}
                  </p>
                </div>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${
                    m.status === "Invited" ? "bg-amber-50 text-amber-700 border-amber-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"
                  }`}
                >
                  {m.status}
                </span>
                {admin && !self(m) ? (
                  <select
                    aria-label={`Role for ${m.name}`}
                    value={ROLES.includes(m.role as (typeof ROLES)[number]) ? m.role : ""}
                    onChange={(e) => changeRole(m, e.target.value)}
                    className={`${inputClass} w-32`}
                  >
                    {!ROLES.includes(m.role as (typeof ROLES)[number]) && <option value="">{m.role}</option>}
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs font-semibold text-gray-700 w-32 text-center">{m.role}</span>
                )}
                {admin && m.status === "Invited" && (
                  <button className={secondaryButton} onClick={() => renew(m)}>
                    <Link2 size={13} /> New link
                  </button>
                )}
                {admin && !self(m) && (
                  <button className={secondaryButton} onClick={() => remove(m)} aria-label={`Remove ${m.name}`}>
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-[11px] text-gray-500">
        Two-factor sign-in is not available yet. Roles: {Object.entries(ROLE_HELP).map(([r, h]) => `${r}: ${h}`).join(". ")}.
      </p>

      <Modal title="Invite a member" open={inviteOpen} onClose={() => setInviteOpen(false)}>
        <form onSubmit={invite} className="space-y-3">
          <div>
            <label htmlFor="inv-name" className={labelClass}>
              Name
            </label>
            <input id="inv-name" required maxLength={120} className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label htmlFor="inv-email" className={labelClass}>
              Email (they sign in with it)
            </label>
            <input id="inv-email" type="email" required className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </div>
          <div>
            <label htmlFor="inv-role" className={labelClass}>
              Role
            </label>
            <select id="inv-role" className={inputClass} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-gray-500 mt-1">{ROLE_HELP[form.role]}</p>
          </div>
          {formError && (
            <p role="alert" className="text-xs text-red-700 flex items-center gap-1.5">
              <AlertCircle size={13} /> {formError}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={secondaryButton} onClick={() => setInviteOpen(false)}>
              Cancel
            </button>
            <button type="submit" className={primaryButton} disabled={busy}>
              {busy && <Loader2 size={13} className="animate-spin" />} Create invite link
            </button>
          </div>
        </form>
      </Modal>

      <Modal title={link ? `Invite link for ${link.name}` : "Invite link"} open={link !== null} onClose={() => setLink(null)}>
        {link && <InviteLink link={link.url} onCopy={() => copy(link.url)} />}
      </Modal>

      {notice}
    </div>
  );
}
