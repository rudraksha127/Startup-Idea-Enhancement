"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AlertCircle, ArrowRight, Loader2, Lock } from "lucide-react";

interface Invite {
  name: string;
  email: string;
  role: string;
  organizationName: string;
  expiresAt?: string;
}

const inputClass =
  "w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-[#2b3833] bg-white dark:bg-[#111715] text-[#101413] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0d251f] dark:focus:ring-emerald-500 focus:border-transparent";

/** Public page an invited member opens from the link an admin shared. Sets their password, then sends them to sign in. */
export default function AcceptInvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/auth/invite/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) setLoadError(data.error || "This invitation link is invalid or has expired.");
        else setInvite(data.data);
      })
      .catch(() => !cancelled && setLoadError("Could not reach the server. Try again."));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirm) return setError("The passwords do not match.");
    setSaving(true);
    try {
      const res = await fetch("/api/auth/accept-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || "Could not accept the invitation");
      router.push("/login?joined=1");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept the invitation");
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f6f0] dark:bg-[#0b0f0e] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link href="/" className="inline-flex items-center gap-2.5 text-2xl font-bold tracking-tight text-[#101413] dark:text-white">
          <span className="w-9 h-9 rounded-full bg-[#111614] dark:bg-white text-white dark:text-[#111614] flex items-center justify-center font-bold text-sm">
            A
          </span>
          <span>AgencyOS</span>
        </Link>
        <h1 className="mt-4 font-serif text-3xl font-bold tracking-tight text-[#101413] dark:text-white">Join your team</h1>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white dark:bg-[#151d1a] py-8 px-6 border border-[#161f1b]/10 dark:border-[#22302b] rounded-2xl sm:px-10">
          {!invite && !loadError && (
            <p className="flex items-center justify-center gap-2 text-sm text-[#555956] dark:text-[#9aa29e]">
              <Loader2 size={16} className="animate-spin" /> Checking your invitation…
            </p>
          )}

          {loadError && (
            <div className="space-y-4 text-center">
              <p className="flex items-center justify-center gap-2 text-sm text-red-700 dark:text-red-300">
                <AlertCircle size={16} /> {loadError}
              </p>
              <p className="text-xs text-[#555956] dark:text-[#9aa29e]">Ask the person who invited you for a new link.</p>
            </div>
          )}

          {invite && (
            <form onSubmit={submit} className="space-y-4">
              <p className="text-sm text-[#101413] dark:text-gray-200">
                <strong>{invite.name}</strong>, you have been invited to <strong>{invite.organizationName || "a workspace"}</strong> as{" "}
                <strong>{invite.role}</strong>. You will sign in as <strong>{invite.email}</strong>.
              </p>

              {error && (
                <p role="alert" className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                  <AlertCircle size={15} /> {error}
                </p>
              )}

              {[
                { id: "password", label: "Choose a password", value: password, set: setPassword },
                { id: "confirm", label: "Repeat the password", value: confirm, set: setConfirm },
              ].map((f) => (
                <div key={f.id}>
                  <label htmlFor={f.id} className="block text-xs font-semibold text-[#101413] dark:text-gray-200 mb-1">
                    {f.label}
                  </label>
                  <div className="relative">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-gray-400">
                      <Lock size={15} />
                    </span>
                    <input
                      id={f.id}
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={f.value}
                      onChange={(e) => f.set(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>
              ))}
              <p className="text-xs text-[#555956] dark:text-[#9aa29e]">At least 8 characters.</p>

              <button
                type="submit"
                disabled={saving}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[#101513] hover:bg-[#1a2c27] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold disabled:opacity-50"
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <>Set password and continue <ArrowRight size={14} /></>}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
