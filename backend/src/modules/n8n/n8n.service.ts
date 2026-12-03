import { LeadsRepository } from "../../repositories/leads.repository.js";
import { LeadsService, type LeadDto } from "../leads/leads.service.js";
import { HttpError } from "../../common/http-error.js";
import type { LeadRecord } from "../../infrastructure/persistence/records.js";
import { signTimestamped } from "../../common/webhook-signature.js";

export interface N8nAuditPayload {
  leadId?: string;
  website?: string;
  websiteUrl?: string;
  businessName?: string;
  websiteScore?: number;
  opportunityScore?: number;
  performanceScore?: number;
  seoScore?: number;
  mobileFriendly?: boolean;
  issuesFound?: string[];
  recommendedServices?: string[];
  performanceScores?: {
    website?: number;
    seo?: number;
    performance?: number;
    mobile?: number;
    accessibility?: number;
    security?: number;
  };
  auditSummary?: string;
  issues?: Array<{
    type: "critical" | "warning" | "passed";
    title: string;
    detail: string;
  }>;
}

export interface N8nProspectItem {
  name?: string;
  businessName?: string;
  category?: string;
  location?: string;
  city?: string;
  website?: string;
  phone?: string;
  email?: string;
  source?: string;
  rating?: number;
}

/** A 0–100 score from the payload, or undefined. Values are never invented. */
function score(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 100 ? value : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export class N8nService {
  /**
   * Inbound audit results from an n8n worker. Matching is restricted to `orgId`, and only
   * values present in the payload are stored: no default scores, technologies or issues.
   */
  static async handleLeadAuditWebhook(orgId: string, input: Record<string, unknown>) {
    const payload = input as N8nAuditPayload;
    const site = text(payload.website) || text(payload.websiteUrl);
    const name = text(payload.businessName);
    const performance = score(payload.performanceScores?.performance) ?? score(payload.performanceScore);
    const seo = score(payload.performanceScores?.seo) ?? score(payload.seoScore);
    const accessibility = score(payload.performanceScores?.accessibility);
    const mobile = score(payload.performanceScores?.mobile);
    const oppScore = score(payload.opportunityScore) ?? (performance !== undefined ? Math.max(10, 100 - performance) : undefined);

    let targetLead: LeadRecord | null = null;
    if (text(payload.leadId)) {
      targetLead = await LeadsRepository.findById(payload.leadId as string, orgId);
    }
    if (!targetLead && site) {
      targetLead = await LeadsRepository.findByWebsite(site, orgId);
    }
    if (!targetLead && name) {
      targetLead = await LeadsRepository.findByName(name, orgId);
    }

    if (!targetLead) {
      return {
        success: true,
        action: "LEAD_NOT_FOUND",
        processed: false,
        leadId: null,
        syncedAt: new Date().toISOString(),
        source: "n8n-workflow-audit",
      };
    }

    if (oppScore !== undefined) {
      await LeadsRepository.update(targetLead.leadId, orgId, { opportunityScore: oppScore });
    }

    const hasFullScores = [performance, seo, accessibility, mobile].every((v) => v !== undefined);
    if (hasFullScores) {
      await LeadsRepository.saveAudit({
        auditId: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        leadId: targetLead.leadId,
        organizationId: orgId,
        performanceScore: performance!,
        seoScore: seo!,
        accessibilityScore: accessibility!,
        mobileScore: mobile!,
        issuesJson: payload.issues || payload.issuesFound ? JSON.stringify(payload.issues || payload.issuesFound) : undefined,
      });
    }

    const issues = Array.isArray(payload.issuesFound) ? payload.issuesFound.filter((i) => typeof i === "string") : [];
    await LeadsRepository.addNote({
      noteId: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      leadId: targetLead.leadId,
      organizationId: orgId,
      author: "n8n audit worker",
      text: [
        "n8n website audit received.",
        oppScore !== undefined ? `Opportunity score: ${oppScore}/100.` : "No opportunity score supplied.",
        hasFullScores ? "Full audit scores stored." : "Incomplete scores; no audit record stored.",
        issues.length ? `Issues: ${issues.join(", ")}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    });

    return {
      success: true,
      action: "AUDIT_PROCESSED",
      processed: true,
      leadId: targetLead.leadId,
      opportunityScore: oppScore ?? null,
      auditStored: hasFullScores,
      syncedAt: new Date().toISOString(),
      source: "n8n-workflow-audit",
    };
  }

  /**
   * Inbound prospects from n8n. Only supplied fields are stored: no invented phone numbers,
   * websites, ratings or scores. Duplicates (same name in the same org) are skipped.
   */
  static async handleProspectSyncWebhook(orgId: string, prospects: unknown[]) {
    if (!Array.isArray(prospects) || prospects.length === 0) {
      return { success: true, received: 0, synced: 0, ingestedCount: 0, suppressedCount: 0, leads: [] };
    }

    let ingestedCount = 0;
    let invalidCount = 0;
    let duplicateCount = 0;
    const ingestedLeads: LeadDto[] = [];

    for (const raw of prospects) {
      const item = (raw && typeof raw === "object" ? raw : {}) as N8nProspectItem;
      const bName = text(item.businessName) || text(item.name);
      if (!bName) {
        invalidCount++;
        continue;
      }

      const existing = await LeadsRepository.findByName(bName, orgId);
      if (existing) {
        duplicateCount++;
        continue;
      }

      const city = text(item.city) || text(item.location);
      const rating = typeof item.rating === "number" && item.rating >= 0 && item.rating <= 5 ? item.rating : undefined;
      // Same deterministic dedupe as a manual create (place id, domain, phone, email).
      let newLead: LeadDto;
      try {
        newLead = await LeadsService.createLead(
          {
            businessName: bName.slice(0, 200),
            category: text(item.category)?.slice(0, 100),
            city: city?.slice(0, 100),
            phone: text(item.phone)?.slice(0, 40),
            website: text(item.website)?.slice(0, 500),
            rating,
            source: (text(item.source) || "n8n").slice(0, 100),
          },
          orgId,
          { userId: "n8n" }
        );
      } catch (err) {
        if (err instanceof HttpError && err.code === "DUPLICATE_LEAD") {
          duplicateCount++;
          continue;
        }
        throw err;
      }

      ingestedLeads.push(newLead);
      ingestedCount++;
    }

    return {
      success: true,
      received: prospects.length,
      synced: ingestedCount,
      ingestedCount,
      duplicateCount,
      invalidCount,
      syncedAt: new Date().toISOString(),
      sampleLead: ingestedLeads[0] || null,
    };
  }

  /**
   * Milestone 4.3 Outbound trigger: Dispatches execution signal to an n8n webhook workflow
   * with live HTTP POST or deterministic sandbox fallback.
   */
  /**
   * Dispatches a whitelisted workflow to n8n. The request is signed with N8N_WEBHOOK_SECRET so
   * n8n can verify it came from AgencyOS. Results are reported honestly: nothing is "dispatched"
   * unless n8n accepted it.
   */
  static async triggerWorkflow(workflowName: string, orgId: string, payload: Record<string, unknown>) {
    const n8nWebhookUrl = process.env.N8N_WEBHOOK_URL?.trim();
    const secret = process.env.N8N_WEBHOOK_SECRET?.trim();
    const executionId = "exec_n8n_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const base = { workflow: workflowName, executionId };

    if (!n8nWebhookUrl || !/^https?:\/\//.test(n8nWebhookUrl) || !secret) {
      return {
        ...base,
        success: false,
        dispatched: false,
        status: "NOT_CONFIGURED",
        httpStatus: 503,
        message: "n8n is not configured (N8N_WEBHOOK_URL and N8N_WEBHOOK_SECRET are required).",
      };
    }

    const body = JSON.stringify({
      executionId,
      workflowName,
      organizationId: orgId,
      timestamp: new Date().toISOString(),
      payload,
    });

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${n8nWebhookUrl.replace(/\/$/, "")}/${encodeURIComponent(workflowName)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-AgencyOS-Execution-ID": executionId,
          "X-AgencyOS-Signature": signTimestamped(body, secret),
        },
        body,
        signal: controller.signal,
      });
      clearTimeout(timeout);
      return {
        ...base,
        success: res.ok,
        dispatched: res.ok,
        status: res.ok ? "DISPATCHED" : "REJECTED_BY_N8N",
        httpStatus: res.ok ? 200 : 502,
        responseStatus: res.status,
        message: res.ok ? `Dispatched to n8n workflow "${workflowName}".` : `n8n responded with HTTP ${res.status}.`,
      };
    } catch {
      return {
        ...base,
        success: false,
        dispatched: false,
        status: "UNREACHABLE",
        httpStatus: 502,
        message: "n8n could not be reached.",
      };
    }
  }

  /**
   * Milestone 4.3 Bi-directional sync status & workflow registry check.
   */
  static async getSyncStatus() {
    const n8nWebhookUrl = process.env.N8N_WEBHOOK_URL;
    const isConfigured = Boolean(n8nWebhookUrl && n8nWebhookUrl.startsWith("http"));

    const workflows = [
      { id: "lead-audit", name: "Autonomous Website & Core Web Vitals Auditor", trigger: "webhook", direction: "INBOUND" },
      { id: "prospect-discovery", name: "Indian SMB Registry & GST Ingestion Pipeline", trigger: "scheduled", direction: "INBOUND" },
      { id: "outreach-dispatch", name: "Multi-Channel WhatsApp & Email Outreach Queue", trigger: "webhook", direction: "OUTBOUND" },
      { id: "uptime-sla-monitor", name: "6-Hour Retainer Uptime & SSL Monitor", trigger: "cron", direction: "BI_DIRECTIONAL" },
      { id: "client-monthly-report", name: "Monthly Performance PDF Report Generator", trigger: "scheduled", direction: "OUTBOUND" },
    ];

    return {
      success: true,
      syncEnabled: true,
      engine: "n8n Workflow Automation",
      status: isConfigured ? "CONNECTED" : "STANDBY_LOCAL",
      configured: isConfigured,
      webhookBaseUrl: n8nWebhookUrl || "http://localhost:5678",
      registeredWorkflows: workflows,
      activeWorkflows: workflows,
      lastSyncTimestamp: new Date().toISOString(),
    };
  }
}
