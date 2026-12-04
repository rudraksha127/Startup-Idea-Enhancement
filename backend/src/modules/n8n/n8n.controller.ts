import { Request, Response } from "express";
import { z } from "zod";
import { N8nService } from "./n8n.service.js";
import { DiscoveryService } from "../discovery/discovery.service.js";
import { HttpError } from "../../common/http-error.js";
import { safeEqualHex, verifyTimestampedSignature } from "../../common/webhook-signature.js";
import { OrganizationsRepository } from "../../repositories/organizations.repository.js";

export const N8N_SIGNATURE_HEADER = "x-n8n-signature";
export const N8N_SECRET_HEADER = "x-n8n-secret";

function headerValue(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Authenticates an inbound n8n webhook and returns the parsed JSON body (SECURITY_ASSESSMENT S3).
 *
 * - The secret is required in every environment. With no secret configured, nothing is accepted (503).
 * - Preferred: `x-n8n-signature: t=<unix>,v1=<hmac-sha256 of "t.rawBody">` over the RAW body, with a 5-minute replay window.
 * - Also accepted: n8n's built-in Header Auth (`x-n8n-secret: <secret>`), compared in constant time.
 */
export function authenticateN8nWebhook(req: Request): Record<string, unknown> {
  const secret = process.env.N8N_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new HttpError(503, "N8N_WEBHOOK_SECRET is not configured", "WEBHOOK_NOT_CONFIGURED");
  }

  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  const signature = headerValue(req, N8N_SIGNATURE_HEADER);
  const sharedSecret = headerValue(req, N8N_SECRET_HEADER);

  const signatureValid = verifyTimestampedSignature(rawBody, signature, secret);
  const sharedSecretValid = Boolean(sharedSecret && safeEqualHex(sharedSecret, secret));
  if (!signatureValid && !sharedSecretValid) {
    throw new HttpError(401, "Invalid webhook secret or signature", "WEBHOOK_SIGNATURE_INVALID");
  }

  try {
    const parsed = JSON.parse(rawBody || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Webhook body must be a JSON object", "WEBHOOK_PAYLOAD_INVALID");
  }
}

/** Every inbound n8n payload must name the tenant it belongs to, and that tenant must exist. */
async function requireWebhookOrg(body: Record<string, unknown>): Promise<string> {
  const orgId = typeof body.organizationId === "string" ? body.organizationId.trim() : "";
  if (!orgId) {
    throw new HttpError(400, "organizationId is required in the webhook payload", "ORG_REQUIRED");
  }
  const org = await OrganizationsRepository.findById(orgId);
  if (!org) {
    throw new HttpError(404, "Organization not found", "ORG_NOT_FOUND");
  }
  return org.orgId;
}

/**
 * Outbound workflows that may be triggered from AgencyOS. They mirror the webhook paths of the
 * workflow JSON files in n8n/workflows. Anything else is rejected, so a caller cannot reach an
 * arbitrary n8n path (SECURITY_ASSESSMENT S4).
 */
export const TRIGGERABLE_WORKFLOWS = [
  "agent-dispatcher",
  "client-onboarding",
  "lead-enrichment",
  "lead-qualification",
  "maintenance-sla",
  "market-research",
  "meeting-coordination",
  "outreach-strategy",
  "project-planning",
  "proposal-generation",
  "prospect-discovery",
  "reply-classification",
  "trigger-business-discovery",
  "website-audit",
  "website-qa",
] as const;

const TriggerWorkflowSchema = z.enum(TRIGGERABLE_WORKFLOWS);

export class N8nController {
  static handleLeadAuditWebhook = async (req: Request, res: Response) => {
    const body = authenticateN8nWebhook(req);
    const orgId = await requireWebhookOrg(body);
    const result = await N8nService.handleLeadAuditWebhook(orgId, body);
    return res.status(200).json(result);
  };

  static handleProspectSyncWebhook = async (req: Request, res: Response) => {
    const body = authenticateN8nWebhook(req);
    const orgId = await requireWebhookOrg(body);
    const prospects = Array.isArray(body.prospects) ? body.prospects : [];
    const result = await N8nService.handleProspectSyncWebhook(orgId, prospects);
    return res.status(200).json(result);
  };

  /**
   * Signed wake-up for daily discovery, for hosts that sleep the API (the in-process timer then
   * never fires). Runs the same idempotent tick: at most one run per search per day.
   */
  static handleDiscoveryTick = async (req: Request, res: Response) => {
    authenticateN8nWebhook(req);
    const result = await DiscoveryService.tick();
    return res.status(200).json({ success: true, ...result });
  };

  static triggerWorkflow = async (req: Request, res: Response) => {
    const raw = Array.isArray(req.params.workflow) ? req.params.workflow[0] : req.params.workflow;
    const parsed = TriggerWorkflowSchema.safeParse(raw);
    if (!parsed.success) {
      throw new HttpError(400, "Unknown workflow", "WORKFLOW_UNKNOWN");
    }
    const orgId = req.user?.organizationId;
    if (!orgId) throw new HttpError(401, "Unauthorized");
    const result = await N8nService.triggerWorkflow(parsed.data, orgId, req.body ?? {});
    return res.status(result.dispatched ? 200 : result.httpStatus).json(result);
  };

  static getSyncStatus = async (_req: Request, res: Response) => {
    const status = await N8nService.getSyncStatus();
    return res.status(200).json(status);
  };
}
