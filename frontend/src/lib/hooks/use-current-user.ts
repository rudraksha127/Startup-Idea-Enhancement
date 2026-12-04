"use client";

import { useEffect, useState } from "react";

export interface CurrentUser {
  name: string;
  email: string;
  role: string;
  organizationName?: string;
}

let cached: Promise<CurrentUser | null> | null = null;

/** The signed-in user from the API (/auth/me), fetched once per page load. Null while loading or when signed out. */
export function useCurrentUser(): CurrentUser | null {
  const [user, setUser] = useState<CurrentUser | null>(null);
  useEffect(() => {
    cached ??= fetch("/api/auth/me", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) return null;
        const body = await res.json();
        const u = body.user ?? {};
        return {
          name: u.name ?? u.email ?? "",
          email: u.email ?? "",
          role: u.role ?? "",
          organizationName: body.organization?.name ?? u.organization?.name,
        };
      })
      .catch(() => null);
    let live = true;
    cached.then((u) => live && setUser(u));
    return () => {
      live = false;
    };
  }, []);
  return user;
}

export function initials(name: string | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
