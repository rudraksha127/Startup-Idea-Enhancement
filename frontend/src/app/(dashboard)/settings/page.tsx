"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Building2, CheckCircle2, CircleSlash, Loader2, PlugZap, RefreshCw, ShieldCheck, Webhook } from "lucide-react";
import { bodyError, formatDate, inputClass, labelClass, primaryButton, secondaryButton } from "@/features/business/model";
import { useNotice } from "@/features/business/ui";
import { useCurrentUser } from "@/lib/hooks/use-current-user";

interface Organization {
  id: string;
  name: string;
  slug: string;
  plan: string;
  credits: number;
  createdAt?: string;
}

interface ComplianceFact {
  id: string;
  label: string;
  inPlace: boolean;
  detail: string;
}

type IntegrationStatus = "CONNECTED" | "CONFIGURED" | "NOT_CONFIGURED" | "FAILED" | "NOT_USED";

interface Integration {
  id: string;
  provider: string;
  category: string;
  status: IntegrationStatus;
  usedFor: string;
  env: string[];
  message: string;
  latencyMs?: number;
  checkedAt: string;
}

interface WebhookInfo {
  path: string;
  service: string;
  accepting: boolean;
  note: string;
}

// "telegram" sends one test message to the founder's own chat.
const LIVE_CHECKS = new Set(["database", "gemini", "openai", "telegram"]);

const STATUS_LABEL: Record<IntegrationStatus, { text: string; style: string }> = {
  CONNECTED: { text: "Connected", style: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  CONFIGURED: { text: "Key set, not checked", style: "bg-sky-50 text-sky-700 border-sky-200" },
  NOT_CONFIGURED: { text: "Not configured", style: "bg-gray-50 text-gray-600 border-gray-200" },
  FAILED: { text: "Check failed", style: "bg-red-50 text-red-700 border-red-200" },
  NOT_USED: { text: "Not used yet", style: "bg-gray-50 text-gray-500 border-gray-200" },
};

const isAdmin = (role?: string) => ["owner", "founder", "admin"].includes((role ?? "").toLowerCase());

function Panel({ title, icon, children, action }: { title: string; icon: React.ReactNode; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section aria-label={title} className="bg-white rounded-2xl border border-gray-200 p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <h2 className="text-sm font-bold text-[#101413] flex items-center gap-2">
          {icon} {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export default function SettingsPage() {
  const me = useCurrentUser();
  const admin = isAdmin(me?.role);
  const { flash, view: notice } = useNotice();

  const [org, setOrg] = useState<Organization | null>(null);
  const [compliance, setCompliance] = useState<ComplianceFact[]>([]);
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [webhooks, setWebhooks] = useState<WebhookInfo[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [settingsRes, diagRes] = await Promise.all([
        fetch("/api/settings", { cache: "no-store" }),
        fetch("/api/integrations/diagnostics", { cache: "no-store" }),
      ]);
      const settings = await settingsRes.json().catch(() => ({}));
      if (!settingsRes.ok) throw new Error(bodyError(settings, "Could not load settings"));
      setOrg(settings.data.organization);
      setName(settings.data.organization?.name ?? "");
      setCompliance(settings.data.compliance ?? []);
      const diag = await diagRes.json().catch(() => ({}));
      if (diagRes.ok) {
        setIntegrations(diag.data.providers ?? []);
        setWebhooks(diag.data.webhooks ?? []);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Could not load settings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const rename = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationName: name }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Could not rename the workspace"));
      setOrg(data.data.organization);
      flash("ok", "Workspace renamed");
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Could not rename the workspace");
    } finally {
      setSaving(false);
    }
  };

  const check = async (id: string) => {
    setChecking(id);
    try {
      const res = await fetch("/api/integrations/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(bodyError(data, "Check failed"));
      const result: Integration = data.result;
      setIntegrations((list) => list.map((i) => (i.id === id ? result : i)));
      flash(result.status === "CONNECTED" ? "ok" : "error", `${result.provider}: ${result.message}`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Check failed");
    } finally {
      setChecking(null);
    }
  };

  if (loading && !org) {
    return (
      <div className="p-8 flex items-center gap-2 text-sm text-gray-500">
        <Loader2 size={16} className="animate-spin" /> Loading settings…
      </div>
    );
  }

  return (
    <div className="p-6 lg:p-8 max-w-5xl mx-auto space-y-5">
      <header>
        <h1 className="font-serif text-2xl font-bold text-[#101413]">Settings</h1>
        <p className="text-xs text-gray-500 mt-1">What is stored for this workspace, and what is actually connected.</p>
      </header>

      {loadError && (
        <p role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center gap-2">
          <AlertCircle size={15} /> {loadError}
          <button onClick={load} className="ml-auto underline font-semibold">
            Retry
          </button>
        </p>
      )}

      {org && (
        <Panel title="Workspace" icon={<Building2 size={16} />}>
          <div className="grid gap-5 md:grid-cols-2">
            <form onSubmit={rename} className="space-y-3">
              <div>
                <label htmlFor="org-name" className={labelClass}>
                  Workspace name
                </label>
                <input
                  id="org-name"
                  className={inputClass}
                  value={name}
                  maxLength={120}
                  disabled={!admin}
                  onChange={(e) => setName(e.target.value)}
                />
                {!admin && <p className="text-[11px] text-gray-500 mt-1">Only an owner or admin can rename the workspace.</p>}
              </div>
              {admin && (
                <button type="submit" className={primaryButton} disabled={saving || !name.trim() || name.trim() === org.name}>
                  {saving && <Loader2 size={13} className="animate-spin" />} Save name
                </button>
              )}
            </form>
            <dl className="grid grid-cols-2 gap-3 text-xs">
              {[
                ["Workspace ID", org.slug || org.id],
                ["Plan", org.plan || "—"],
                ["Credits left", String(org.credits ?? 0)],
                ["Created", org.createdAt ? formatDate(org.createdAt) : "—"],
                ["Signed in as", me ? `${me.name} (${me.role})` : "…"],
                ["Email", me?.email || "…"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-gray-500">{k}</dt>
                  <dd className="font-semibold text-[#101413] break-all">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Panel>
      )}

      <Panel
        title="Integrations"
        icon={<PlugZap size={16} />}
        action={
          <button onClick={load} className={secondaryButton} disabled={loading}>
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        }
      >
        <p className="text-xs text-gray-500 mb-3">
          “Connected” only appears after a live check. Keys are set in the API server’s environment, never in this page.
        </p>
        {integrations.length === 0 ? (
          <p className="text-xs text-gray-500">Integration status is unavailable.</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {integrations.map((i) => (
              <li key={i.id} className="py-3 flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-[#101413]">
                    {i.provider} <span className="font-normal text-gray-500">· {i.usedFor}</span>
                  </p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    {i.message}
                    {i.latencyMs !== undefined && ` (${i.latencyMs} ms)`}
                  </p>
                  {i.env.length > 0 && <p className="text-[11px] text-gray-400 mt-0.5 font-mono">{i.env.join(", ")}</p>}
                </div>
                <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${STATUS_LABEL[i.status].style}`}>
                  {STATUS_LABEL[i.status].text}
                </span>
                {admin && LIVE_CHECKS.has(i.id) && i.status !== "NOT_CONFIGURED" && (
                  <button onClick={() => check(i.id)} className={secondaryButton} disabled={checking !== null}>
                    {checking === i.id ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Check now
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {webhooks.length > 0 && (
        <Panel title="Incoming webhooks" icon={<Webhook size={16} />}>
          <ul className="divide-y divide-gray-100">
            {webhooks.map((w) => (
              <li key={w.path} className="py-2.5 flex flex-wrap items-center gap-3 text-xs">
                <code className="font-mono text-[11px] text-[#101413] break-all">{w.path}</code>
                <span className="text-gray-500">{w.service}</span>
                <span className={`ml-auto font-semibold ${w.accepting ? "text-emerald-700" : "text-gray-500"}`}>{w.note}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="Compliance" icon={<ShieldCheck size={16} />}>
        <p className="text-xs text-gray-500 mb-3">Facts about what the code does today, including what is still missing.</p>
        <ul className="space-y-3">
          {compliance.map((c) => (
            <li key={c.id} className="flex gap-3">
              {c.inPlace ? (
                <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" aria-label="In place" />
              ) : (
                <CircleSlash size={16} className="text-amber-600 shrink-0 mt-0.5" aria-label="Not in place" />
              )}
              <div>
                <p className="text-xs font-bold text-[#101413]">
                  {c.label} <span className={`font-semibold ${c.inPlace ? "text-emerald-700" : "text-amber-700"}`}>· {c.inPlace ? "In place" : "Not in place"}</span>
                </p>
                <p className="text-[11px] text-gray-500 mt-0.5">{c.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      {notice}
    </div>
  );
}
