import { Request } from "express";
import { HttpError } from "./http-error.js";

/**
 * Returns the authenticated user's organization. There is deliberately no fallback: an
 * unauthenticated request used to be silently attached to an auto-created demo org
 * (SECURITY_ASSESSMENT S3), which let anonymous callers write into a shared tenant.
 */
export async function resolveOrgId(req: Request): Promise<string> {
  const orgId = req.user?.organizationId;
  if (!orgId) {
    throw new HttpError(401, "Unauthorized: no organization in session", "ORG_REQUIRED");
  }
  return orgId;
}

/**
 * Extracts a single string ID from Express request parameters safely.
 */
export function extractId(param: string | string[] | undefined): string {
  if (Array.isArray(param)) return param[0] || "";
  return param || "";
}
