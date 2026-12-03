import { Request, Response, NextFunction } from "express";

/**
 * Minimal deterministic RBAC (SECURITY_ASSESSMENT S7).
 *
 * Stored role labels vary ("Founder", "owner", "Admin", "Operator", "Developer"…), so they are
 * normalised to three privilege levels. Unknown labels get the lowest level: fail closed.
 */
export type PrivilegeLevel = "owner" | "admin" | "member";

const RANK: Record<PrivilegeLevel, number> = { member: 0, admin: 1, owner: 2 };

export function normalizeRole(role: string | undefined | null): PrivilegeLevel {
  const r = (role ?? "").trim().toLowerCase();
  if (r === "owner" || r === "founder") return "owner";
  if (r === "admin") return "admin";
  return "member";
}

export function hasAtLeast(role: string | undefined | null, level: PrivilegeLevel): boolean {
  return RANK[normalizeRole(role)] >= RANK[level];
}

/** Rejects (403) unless the authenticated user has at least `level`. Use after requireAuth. */
export function requireRole(level: PrivilegeLevel) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: "Unauthorized", requestId: req.id });
    }
    if (!hasAtLeast(req.user.role, level)) {
      return res.status(403).json({
        error: "Forbidden",
        message: `This action requires the ${level} role or higher`,
        requestId: req.id,
      });
    }
    next();
  };
}
